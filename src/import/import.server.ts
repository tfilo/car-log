import type { ActionResult } from '../action-result';
import type { SessionUser } from '../auth/auth.types';
import { getEnv } from '../config/env.server';
import { db } from '../db.server';
import { toDbDate, toDbDateTime } from '../date-time.server';
import type { Prisma } from '../generated/prisma/client';
import { i18n } from '../i18n';
import { refuelingData } from '../refuelings/refuelings.server';
import { readBody } from '../request-body.server';
import { deletePictures, storePicture } from '../vehicles/vehicle-picture.server';
import { vehiclesErrorKey } from '../vehicles/vehicles-error-key';
import { isVehiclesError } from '../vehicles/vehicles.errors';
import type { PictureId } from '../vehicles/vehicles.schema';
import { checkImportFile, type ImportIssue } from './import-check';
import { ImportError, ImportErrorCode } from './import.errors';
import { megabytesToBytes, type ImportVehicle } from './import.schema';

/** How much an Import added. */
export type ImportSummary = { vehicles: number; refuelings: number; expenses: number };

/** The outcome of an Import: what it added, or why it was refused, with every problem of a refused file. */
export type ImportResult = ActionResult<ImportSummary, ImportErrorCode, ImportIssue[]>;

/** Adds one Vehicle of the file, with its picture, Fuels, Categories, Refuelings and Expenses, to the User's Vehicles. */
async function addVehicle(
    tx: Prisma.TransactionClient,
    actor: SessionUser,
    vehicle: ImportVehicle,
    pictureId: PictureId | null,
    now: string
): Promise<void> {
    const timestamps = { createdAt: toDbDateTime(now), updatedAt: toDbDateTime(now) };
    const { id: vehicleId, categories } = await tx.vehicle.create({
        data: {
            userId: actor.id,
            manufacturer: vehicle.manufacturer,
            model: vehicle.model,
            firstRegistration: vehicle.firstRegistration === null ? null : toDbDate(vehicle.firstRegistration),
            licensePlate: vehicle.licensePlate,
            vin: vehicle.vin,
            colour: vehicle.colour,
            pictureId,
            ...timestamps,
            fuels: { create: vehicle.fuels.map((fuel) => ({ fuel })) },
            categories: { create: vehicle.categories.map((category) => ({ ...category, ...timestamps })) }
        },
        select: { id: true, categories: { select: { id: true, name: true } } }
    });
    // Category names are unique regardless of letter case, and an Expense names its Category in any case.
    const categoryIds = new Map(categories.map(({ id, name }) => [name.toLowerCase(), id]));
    await tx.refueling.createMany({
        data: vehicle.refuelings.map((refueling) => ({ ...refuelingData(refueling), vehicleId, ...timestamps }))
    });
    await tx.expense.createMany({
        data: vehicle.expenses.map(({ category, ...expense }) => ({
            ...expense,
            vehicleId,
            categoryId: categoryIds.get(category.toLowerCase())!,
            dateTime: toDbDateTime(expense.dateTime),
            ...timestamps
        }))
    });
}

/**
 * Stores the picture of each Vehicle that has one, as an upload would be stored, and returns the picture ids in the
 * order of the Vehicles. A picture that an upload would refuse refuses the file: the pictures stored so far are deleted.
 */
async function storePictures(vehicles: ImportVehicle[]): Promise<(PictureId | null)[]> {
    const pictureIds: (PictureId | null)[] = [];
    const issues: ImportIssue[] = [];
    for (const [index, { picture }] of vehicles.entries()) {
        if (picture === null) {
            pictureIds.push(null);
            continue;
        }
        try {
            pictureIds.push(await storePicture(new Blob([new Uint8Array(Buffer.from(picture, 'base64'))])));
        } catch (error) {
            if (!isVehiclesError(error)) {
                await deletePictures(pictureIds.filter((id) => id !== null));
                throw error;
            }
            pictureIds.push(null);
            issues.push({ vehicle: index, record: null, field: 'picture', message: i18n.t(vehiclesErrorKey(error.code)) });
        }
    }
    if (issues.length > 0) {
        await deletePictures(pictureIds.filter((id) => id !== null));
        throw new ImportError(ImportErrorCode.INVALID_FILE, issues);
    }
    return pictureIds;
}

/** The text of the Backup in an upload's body. Refuses one larger than `BACKUP_MAX_MB`, without reading more of it than that. */
export async function readBackup(request: Request): Promise<string> {
    const { backupMaxMegabytes } = getEnv();
    const bytes = await readBody(request, megabytesToBytes(backupMaxMegabytes));
    if (!bytes) {
        throw new ImportError(ImportErrorCode.INVALID_FILE, [
            { vehicle: null, record: null, field: null, message: i18n.t('import.validation.fileTooLarge', { max: backupMaxMegabytes }) }
        ]);
    }
    // Not `toString`, which would keep a byte order mark.
    return new TextDecoder().decode(bytes);
}

/**
 * Imports the text of a Backup as new Vehicles of the User; existing Vehicles are never changed. The whole file is
 * checked first, its pictures are stored, and the rest is written in one transaction: when anything is wrong, nothing
 * is kept and the refusal lists every problem.
 */
export async function importBackup(actor: SessionUser, content: string, now: string): Promise<ImportSummary> {
    const check = checkImportFile(content);
    if (!check.ok) {
        throw new ImportError(ImportErrorCode.INVALID_FILE, check.issues);
    }
    const { vehicles } = check.file;
    const pictureIds = await storePictures(vehicles);
    try {
        await db.$transaction(async (tx) => {
            for (const [index, vehicle] of vehicles.entries()) {
                await addVehicle(tx, actor, vehicle, pictureIds[index], now);
            }
        });
    } catch (error) {
        // No Vehicle refers to the pictures: they would be left behind for good.
        await deletePictures(pictureIds.filter((id) => id !== null));
        throw error;
    }
    return {
        vehicles: vehicles.length,
        refuelings: vehicles.reduce((sum, vehicle) => sum + vehicle.refuelings.length, 0),
        expenses: vehicles.reduce((sum, vehicle) => sum + vehicle.expenses.length, 0)
    };
}
