import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { fromDbDateTime, toDbDateTime } from '../date-time.server';
import type { Fuel, Prisma } from '../generated/prisma/client';
import { findOdometerConflict, odometerHistory } from '../odometer/odometer-history.server';
import { OdometerRecordKind } from '../odometer/odometer-record';
import { lockOwnVehicle } from '../vehicles/vehicles.server';
import { RefuelingsError, RefuelingsErrorCode } from './refuelings.errors';
import type { RefuelingInput, RefuelingsPageRequest } from './refuelings.schema';
import { consumptionStretches, costPer100Km, rangeConsumption, type DateRange, type RangeConsumption } from './consumption';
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
    /**
     * The Consumption of the stretch this Refueling ends, per 100 km in the Fuel's unit with 2 decimals, or undefined
     * when it ends no measured stretch (the Table's rows cannot hold null). Calculated, never stored.
     */
    consumption: string | undefined;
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
    const [total, rows, stretchRefuelings] = await db.$transaction([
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
        }),
        // A stretch can start on an earlier page, so its Consumption needs every Refueling of the listed Fuels.
        db.refueling.findMany({
            where,
            select: { id: true, fuel: true, amount: true, odometer: true, dateTime: true, fullTank: true, missed: true }
        })
    ]);
    const consumption = new Map(
        consumptionStretches(
            stretchRefuelings.map((row) => ({ ...row, amount: row.amount.toFixed(3), dateTime: fromDbDateTime(row.dateTime) }))
        ).map((stretch) => [stretch.endId, stretch.consumption])
    );
    const items = rows.map((row) => {
        const amount = row.amount.toFixed(3);
        const totalCost = row.totalCost.toFixed(2);
        const price = unitPrice(totalCost, amount);
        if (price === null) {
            throw new Error(`Refueling ${row.id} has an amount of 0, which the schema never lets through`);
        }
        return {
            ...row,
            amount,
            totalCost,
            unitPrice: price,
            dateTime: fromDbDateTime(row.dateTime),
            consumption: consumption.get(row.id)
        };
    });
    return { items, total };
}

/** A Vehicle's figures over a date range, for the Dashboard and Statistics. Calculated, never stored. */
export type VehicleFigures = {
    /** Whether Consumption is only an estimate, as on a Vehicle with more than one Fuel. */
    estimate: boolean;
    /** The Consumption of each Fuel with a stretch that ends inside the range, in the order of the fixed list. */
    consumption: RangeConsumption[];
    /** In EUR with 2 decimals, over all of the Vehicle's Fuels; null when no km were driven in the range. */
    costPer100Km: string | null;
};

/** The Consumption of each Fuel and the Cost per 100 km of one of the User's Vehicles over a date range. */
export async function vehicleFigures(actor: SessionUser, vehicleId: string, range: DateRange): Promise<VehicleFigures> {
    const vehicle = await db.vehicle.findFirst({
        where: { id: vehicleId, userId: actor.id },
        select: { _count: { select: { fuels: true } } }
    });
    if (!vehicle) {
        throw new RefuelingsError(RefuelingsErrorCode.VEHICLE_NOT_FOUND);
    }
    const [rows, readings] = await db.$transaction(async (tx) => [
        await tx.refueling.findMany({
            where: { vehicleId },
            select: { id: true, fuel: true, amount: true, totalCost: true, odometer: true, dateTime: true, fullTank: true, missed: true }
        }),
        await odometerHistory(tx, vehicleId)
    ]);
    const refuelings = rows.map((row) => ({
        ...row,
        amount: row.amount.toFixed(3),
        totalCost: row.totalCost.toFixed(2),
        dateTime: fromDbDateTime(row.dateTime)
    }));
    return {
        estimate: vehicle._count.fuels > 1,
        consumption: rangeConsumption(consumptionStretches(refuelings), range),
        costPer100Km: costPer100Km(refuelings, readings, range)
    };
}

/** The stored form of a Refueling's values: the same, with the date and time as Prisma writes it. */
function refuelingData(input: RefuelingInput) {
    return { ...input, dateTime: toDbDateTime(input.dateTime) };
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
        throw new RefuelingsError(RefuelingsErrorCode[`ODOMETER_${conflict.bound}`], conflict.record);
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
