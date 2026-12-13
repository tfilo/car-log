import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { fromDbDateTime, toDbDateTime } from '../date-time.server';
import type { Fuel, Prisma } from '../generated/prisma/client';
import { OdometerRecordKind, findOdometerConflict } from '../odometer/odometer-history.server';
import { lockOwnVehicle } from '../vehicles/vehicles.server';
import { RefuelingsError, RefuelingsErrorCode } from './refuelings.errors';
import type { RefuelingInput, RefuelingsPageRequest } from './refuelings.schema';
import { unitPrice } from './unit-price';

// Every query here is limited to the acting User's own Vehicles. Nobody else, an Admin included, can see or change them.

/** One row of the Tankovanie list. Amounts are decimal strings with a dot (`40.500`, `65.20`), never floats. */
export type RefuelingListItem = {
    id: string;
    fuel: Fuel;
    /** In the Fuel's unit, with 3 decimals. */
    amount: string;
    /** In EUR, with 2 decimals. */
    totalCost: string;
    /** EUR per unit of the Fuel, with 3 decimals. Calculated, never stored. */
    unitPrice: string;
    odometer: number;
    /** Wall-clock `YYYY-MM-DDTHH:mm:ss` (ADR-0001). */
    dateTime: string;
    fullTank: boolean;
    missed: boolean;
};

/** One page of a Vehicle's Refuelings, and how many there are on all pages. */
export type RefuelingsPage = { items: RefuelingListItem[]; total: number };

/** One page of a Vehicle's Refuelings, newest first, of every Fuel or of one. */
export async function listRefuelings(actor: SessionUser, request: RefuelingsPageRequest): Promise<RefuelingsPage> {
    const { vehicleId, page, pageSize, fuel } = request;
    if (!(await db.vehicle.findFirst({ where: { id: vehicleId, userId: actor.id }, select: { id: true } }))) {
        throw new RefuelingsError(RefuelingsErrorCode.VEHICLE_NOT_FOUND);
    }
    const where: Prisma.RefuelingWhereInput = { vehicleId, ...(fuel === null ? {} : { fuel }) };
    const [total, rows] = await db.$transaction([
        db.refueling.count({ where }),
        db.refueling.findMany({
            where,
            // Refuelings of several Fuels at the same date and time keep a fixed order, the one added last first.
            orderBy: [{ dateTime: 'desc' }, { id: 'desc' }],
            skip: page * pageSize,
            take: pageSize,
            select: {
                id: true,
                fuel: true,
                amount: true,
                totalCost: true,
                odometer: true,
                dateTime: true,
                fullTank: true,
                missed: true
            }
        })
    ]);
    const items = rows.map((row) => {
        const amount = row.amount.toFixed(3);
        const totalCost = row.totalCost.toFixed(2);
        return {
            ...row,
            amount,
            totalCost,
            // A stored amount is always more than 0, so there is always a Unit price.
            unitPrice: unitPrice(totalCost, amount) ?? '0.000',
            dateTime: fromDbDateTime(row.dateTime)
        };
    });
    return { items, total };
}

/** The stored form of a Refueling's values. */
function refuelingData(input: RefuelingInput) {
    return {
        fuel: input.fuel,
        amount: input.amount,
        totalCost: input.totalCost,
        odometer: input.odometer,
        dateTime: toDbDateTime(input.dateTime),
        fullTank: input.fullTank,
        missed: input.missed
    };
}

/**
 * Checks a Refueling against the rest of its Vehicle, inside the transaction that writes it, after the Vehicle is
 * locked: its Fuel must be one of the Vehicle's, no other Refueling may have the same Fuel and date and time, and its
 * Odometer reading must fit the odometer history. `refuelingId` is the Refueling being edited, or null for a new one.
 */
async function checkRefueling(tx: Prisma.TransactionClient, vehicleId: string, input: RefuelingInput, refuelingId: string | null) {
    if (!(await tx.vehicleFuel.findUnique({ where: { vehicleId_fuel: { vehicleId, fuel: input.fuel } }, select: { fuel: true } }))) {
        throw new RefuelingsError(RefuelingsErrorCode.FUEL_NOT_ON_VEHICLE);
    }
    const duplicate = await tx.refueling.findFirst({
        where: {
            vehicleId,
            fuel: input.fuel,
            dateTime: toDbDateTime(input.dateTime),
            ...(refuelingId === null ? {} : { id: { not: refuelingId } })
        },
        select: { id: true }
    });
    if (duplicate) {
        throw new RefuelingsError(RefuelingsErrorCode.DUPLICATE);
    }
    const conflict = await findOdometerConflict(
        tx,
        vehicleId,
        input,
        refuelingId === null ? null : { kind: OdometerRecordKind.REFUELING, id: refuelingId }
    );
    if (conflict) {
        const code = conflict.bound === 'TOO_LOW' ? RefuelingsErrorCode.ODOMETER_TOO_LOW : RefuelingsErrorCode.ODOMETER_TOO_HIGH;
        throw new RefuelingsError(code, conflict.record);
    }
}

/** Records a Refueling for one of the User's Vehicles. */
export async function createRefueling(actor: SessionUser, vehicleId: string, input: RefuelingInput, now: string): Promise<{ id: string }> {
    return db.$transaction(async (tx) => {
        if (!(await lockOwnVehicle(tx, actor, vehicleId))) {
            throw new RefuelingsError(RefuelingsErrorCode.VEHICLE_NOT_FOUND);
        }
        await checkRefueling(tx, vehicleId, input, null);
        return tx.refueling.create({
            data: { ...refuelingData(input), vehicleId, createdAt: toDbDateTime(now), updatedAt: toDbDateTime(now) },
            select: { id: true }
        });
    });
}

/** Replaces the values of one of the User's Refuelings, with the same checks as a new one. Its Vehicle stays the same. */
export async function updateRefueling(actor: SessionUser, refuelingId: string, input: RefuelingInput, now: string): Promise<void> {
    const existing = await db.refueling.findFirst({
        where: { id: refuelingId, vehicle: { userId: actor.id } },
        select: { vehicleId: true }
    });
    if (!existing) {
        throw new RefuelingsError(RefuelingsErrorCode.REFUELING_NOT_FOUND);
    }
    const { vehicleId } = existing;
    await db.$transaction(async (tx) => {
        // The Vehicle, and with it the Refueling, may have been deleted since it was read.
        if (!(await lockOwnVehicle(tx, actor, vehicleId))) {
            throw new RefuelingsError(RefuelingsErrorCode.REFUELING_NOT_FOUND);
        }
        await checkRefueling(tx, vehicleId, input, refuelingId);
        const { count } = await tx.refueling.updateMany({
            where: { id: refuelingId, vehicleId },
            data: { ...refuelingData(input), updatedAt: toDbDateTime(now) }
        });
        if (count === 0) {
            throw new RefuelingsError(RefuelingsErrorCode.REFUELING_NOT_FOUND);
        }
    });
}

/** Deletes one of the User's Refuelings. Deleting a record cannot break the odometer history, so nothing is checked. */
export async function deleteRefueling(actor: SessionUser, refuelingId: string): Promise<void> {
    const { count } = await db.refueling.deleteMany({ where: { id: refuelingId, vehicle: { userId: actor.id } } });
    if (count === 0) {
        throw new RefuelingsError(RefuelingsErrorCode.REFUELING_NOT_FOUND);
    }
}
