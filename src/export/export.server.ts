// The Export: all of a User's Vehicles, with their pictures, Categories, Refuelings and Expenses, as a Backup file
// (docs/backup-format.md) that the Import can restore in full. Ids and system timestamps are not part of it.
import type { z } from 'zod';
import type { SessionUser } from '../auth/auth.types';
import { byName } from '../by-name';
import { db } from '../db.server';
import { fromDbDate, fromDbDateTime } from '../date-time.server';
import { Prisma } from '../generated/prisma/client';
import { IMPORT_FORMAT, IMPORT_VERSION, type importFileSchema } from '../import/import.schema';
import { storedLocation } from '../refuelings/refuelings.server';
import { FUELS } from '../vehicles/fuel';
import { ownVehiclesWhere } from '../vehicles/vehicle-ownership.server';
import { readPicture } from '../vehicles/vehicle-picture.server';
import type { PictureId } from '../vehicles/vehicles.schema';

/** A Backup as the Import reads it. */
export type Backup = z.input<typeof importFileSchema>;

/** A decimal as the Backup writes it: text with a dot and never an exponent, such as `"40.5"`. */
function decimalText(value: Prisma.Decimal): string {
    return value.toFixed();
}

/** The picture's WebP file as base64, or null for none, or when its file is gone. */
async function pictureBase64(pictureId: string | null): Promise<string | null> {
    if (pictureId === null) {
        return null;
    }
    const picture = await readPicture(pictureId as PictureId);
    return picture === null ? null : picture.toString('base64');
}

/** Whether the User has a Vehicle to export. */
export async function hasVehiclesToExport(actor: SessionUser): Promise<boolean> {
    return (await db.vehicle.count({ where: ownVehiclesWhere(actor) })) > 0;
}

/**
 * The User's Backup: their Vehicles by name, each with its Fuels in the order of the fixed list, its Categories by name,
 * and its Refuelings and Expenses oldest first. It is read in one snapshot, so a change made meanwhile is either all in
 * it or not at all.
 */
export async function exportBackup(actor: SessionUser): Promise<Backup> {
    const own = { vehicle: ownVehiclesWhere(actor) };
    // A batch runs its queries one after another in one transaction.
    const [vehicles, fuels, categories, refuelings, expenses] = await db.$transaction(
        [
            db.vehicle.findMany({
                where: ownVehiclesWhere(actor),
                select: {
                    id: true,
                    manufacturer: true,
                    model: true,
                    firstRegistration: true,
                    licensePlate: true,
                    vin: true,
                    colour: true,
                    pictureId: true
                },
                orderBy: { id: 'asc' }
            }),
            db.vehicleFuel.findMany({ where: own }),
            db.category.findMany({
                where: own,
                select: { vehicleId: true, name: true, serviceIntervalKm: true, serviceIntervalMonths: true }
            }),
            db.refueling.findMany({ where: own, orderBy: [{ dateTime: 'asc' }, { id: 'asc' }] }),
            db.expense.findMany({
                where: own,
                orderBy: [{ dateTime: 'asc' }, { id: 'asc' }],
                include: { category: { select: { name: true } } }
            })
        ],
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead }
    );
    vehicles.sort((a, b) => byName.compare(a.manufacturer, b.manufacturer) || byName.compare(a.model, b.model));
    const of = <R extends { vehicleId: string }>(records: R[], vehicleId: string) =>
        records.filter((record) => record.vehicleId === vehicleId);
    return {
        format: IMPORT_FORMAT,
        version: IMPORT_VERSION,
        vehicles: await Promise.all(
            vehicles.map(async (vehicle) => ({
                manufacturer: vehicle.manufacturer,
                model: vehicle.model,
                firstRegistration: vehicle.firstRegistration === null ? null : fromDbDate(vehicle.firstRegistration),
                licensePlate: vehicle.licensePlate,
                vin: vehicle.vin,
                colour: vehicle.colour,
                picture: await pictureBase64(vehicle.pictureId),
                fuels: of(fuels, vehicle.id)
                    .map(({ fuel }) => fuel)
                    .sort((a, b) => FUELS.indexOf(a) - FUELS.indexOf(b)),
                categories: of(categories, vehicle.id)
                    .map(({ name, serviceIntervalKm, serviceIntervalMonths }) => ({ name, serviceIntervalKm, serviceIntervalMonths }))
                    .sort((a, b) => byName.compare(a.name, b.name)),
                refuelings: of(refuelings, vehicle.id).map((refueling) => ({
                    fuel: refueling.fuel,
                    amount: decimalText(refueling.amount),
                    totalCost: decimalText(refueling.totalCost),
                    odometer: refueling.odometer,
                    dateTime: fromDbDateTime(refueling.dateTime),
                    fullTank: refueling.fullTank,
                    missed: refueling.missed,
                    location: storedLocation(refueling.latitude, refueling.longitude)
                })),
                expenses: of(expenses, vehicle.id).map((expense) => ({
                    category: expense.category.name,
                    price: decimalText(expense.price),
                    odometer: expense.odometer,
                    dateTime: fromDbDateTime(expense.dateTime),
                    description: expense.description
                }))
            }))
        )
    };
}
