import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { toDbDate, toDbDateTime } from '../date-time.server';
import type { Prisma } from '../generated/prisma/client';
import { checkImportFile } from './import-check';
import { ImportError, ImportErrorCode } from './import.errors';
import type { ImportVehicle } from './import.schema';

/** How much an Import added. */
export type ImportSummary = { vehicles: number; refuelings: number; expenses: number };

/**
 * The Categories a Vehicle's Expenses need: one for each expense type they use, by name. Names that differ only in
 * letter case are one Category, as Category names are unique regardless of case; the first spelling in the file is kept.
 */
function categoryNames(vehicle: ImportVehicle): Map<string, string> {
    const names = new Map<string, string>();
    for (const { expenseType } of vehicle.expenses) {
        const key = expenseType.toLowerCase();
        if (!names.has(key)) {
            names.set(key, expenseType);
        }
    }
    return names;
}

/** Adds one Vehicle of the file, with its Fuels, Categories, Refuelings and Expenses, to the User's Vehicles. */
async function addVehicle(tx: Prisma.TransactionClient, actor: SessionUser, vehicle: ImportVehicle, now: Date): Promise<void> {
    const timestamps = { createdAt: now, updatedAt: now };
    const names = categoryNames(vehicle);
    const { id: vehicleId, categories } = await tx.vehicle.create({
        data: {
            userId: actor.id,
            manufacturer: vehicle.manufacturer,
            model: vehicle.model,
            firstRegistration: vehicle.firstRegistration === null ? null : toDbDate(vehicle.firstRegistration),
            licensePlate: vehicle.licensePlate,
            vin: vehicle.vin,
            colour: vehicle.colour,
            ...timestamps,
            fuels: { create: vehicle.fuels.map((fuel) => ({ fuel })) },
            // Imported Categories have no Service interval.
            categories: { create: [...names.values()].map((name) => ({ name, ...timestamps })) }
        },
        select: { id: true, categories: { select: { id: true, name: true } } }
    });
    const categoryIds = new Map(categories.map(({ id, name }) => [name.toLowerCase(), id]));
    await tx.refueling.createMany({
        data: vehicle.refuelings.map((refueling) => ({
            ...refueling,
            vehicleId,
            dateTime: toDbDateTime(refueling.dateTime),
            ...timestamps
        }))
    });
    await tx.expense.createMany({
        data: vehicle.expenses.map(({ expenseType, ...expense }) => ({
            ...expense,
            vehicleId,
            categoryId: categoryIds.get(expenseType.toLowerCase())!,
            dateTime: toDbDateTime(expense.dateTime),
            ...timestamps
        }))
    });
}

/**
 * Imports the text of a Refueling Log export as new Vehicles of the User; existing Vehicles are never changed. The
 * whole file is checked first and written in one transaction: when anything is wrong, nothing is written and the
 * refusal lists every problem.
 */
export async function importRefuelingLog(actor: SessionUser, content: string, now: string): Promise<ImportSummary> {
    const check = checkImportFile(content);
    if (!check.ok) {
        throw new ImportError(ImportErrorCode.INVALID_FILE, check.issues);
    }
    const { vehicles } = check.file;
    await db.$transaction(async (tx) => {
        for (const vehicle of vehicles) {
            await addVehicle(tx, actor, vehicle, toDbDateTime(now));
        }
    });
    return {
        vehicles: vehicles.length,
        refuelings: vehicles.reduce((sum, vehicle) => sum + vehicle.refuelings.length, 0),
        expenses: vehicles.reduce((sum, vehicle) => sum + vehicle.expenses.length, 0)
    };
}
