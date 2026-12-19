import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { fromDbDateTime, toDbDateTime } from '../date-time.server';
import type { Fuel, Prisma } from '../generated/prisma/client';
import { loadOdometerHistory } from '../odometer/odometer-history.server';
import { OdometerRecordKind } from '../odometer/odometer-record';
import { findOdometerConflict } from '../odometer/odometer-rule';
import { changeOwnRecord, findOwnVehicleOrThrow, lockOwnVehicleOrThrow, ofOwnVehicle } from '../vehicles/vehicle-ownership.server';
import { RefuelingsError, RefuelingsErrorCode } from './refuelings.errors';
import type { Location, RefuelingInput, RefuelingsPageRequest } from './refuelings.schema';
import { consumptionStretches, type CalculationRefueling } from './consumption';
import { unitPrice } from './unit-price';

// Every query here is limited to the acting User's own Vehicles. Nobody else, an Admin included, can see or change them.

function vehicleNotFound(): RefuelingsError {
    return new RefuelingsError(RefuelingsErrorCode.VEHICLE_NOT_FOUND);
}

function refuelingNotFound(): RefuelingsError {
    return new RefuelingsError(RefuelingsErrorCode.REFUELING_NOT_FOUND);
}

/**
 * Every Refueling of one of the User's Vehicles, or only those of one Fuel, in the form the calculations need. It takes
 * no date range, because a stretch and the km of the Cost per 100 km can start before the range. Someone else's or a
 * missing Vehicle has none: a caller that must refuse it checks the Vehicle itself.
 */
export async function refuelingsForCalculation(
    client: Prisma.TransactionClient,
    actor: SessionUser,
    vehicleId: string,
    fuel: Fuel | null = null
): Promise<CalculationRefueling[]> {
    const rows = await client.refueling.findMany({
        where: { vehicleId, ...ofOwnVehicle(actor), ...(fuel === null ? {} : { fuel }) },
        select: { id: true, fuel: true, amount: true, totalCost: true, odometer: true, dateTime: true, fullTank: true, missed: true }
    });
    return rows.map((row) => ({
        ...row,
        amount: row.amount.toFixed(3),
        totalCost: row.totalCost.toFixed(2),
        dateTime: fromDbDateTime(row.dateTime)
    }));
}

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
     * The Location's latitude and longitude in degrees, both undefined when it has none (the Table's rows cannot hold
     * an object or null).
     */
    latitude: number | undefined;
    longitude: number | undefined;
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
    await findOwnVehicleOrThrow(db, actor, vehicleId, { id: true }, vehicleNotFound);
    const where: Prisma.RefuelingWhereInput = { vehicleId, ...(fuel === null ? {} : { fuel }) };
    const { total, rows, refuelings } = await db.$transaction(async (tx) => ({
        total: await tx.refueling.count({ where }),
        rows: await tx.refueling.findMany({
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
                missed: true,
                latitude: true,
                longitude: true
            }
        }),
        // A stretch can start on an earlier page, so its Consumption needs every Refueling of the listed Fuels.
        refuelings: await refuelingsForCalculation(tx, actor, vehicleId, fuel)
    }));
    const consumption = new Map(consumptionStretches(refuelings).map((stretch) => [stretch.endId, stretch.consumption]));
    const items = rows.map(({ latitude, longitude, ...row }) => {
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
            latitude: latitude?.toNumber(),
            longitude: longitude?.toNumber(),
            consumption: consumption.get(row.id)
        };
    });
    return { items, total };
}

/** The Location stored in a Refueling's columns, or null when it has none. */
export function storedLocation(latitude: Prisma.Decimal | null, longitude: Prisma.Decimal | null): Location | null {
    return latitude === null || longitude === null ? null : { latitude: latitude.toNumber(), longitude: longitude.toNumber() };
}

/** The Location of the Vehicle's latest Refueling that has one, or null when none has. */
export async function latestLocation(actor: SessionUser, vehicleId: string): Promise<Location | null> {
    await findOwnVehicleOrThrow(db, actor, vehicleId, { id: true }, vehicleNotFound);
    const row = await db.refueling.findFirst({
        where: { vehicleId, ...ofOwnVehicle(actor), latitude: { not: null }, longitude: { not: null } },
        orderBy: [{ dateTime: 'desc' }, { id: 'desc' }],
        select: { latitude: true, longitude: true }
    });
    return row === null ? null : storedLocation(row.latitude, row.longitude);
}

/** The stored form of a Refueling's values: the date and time as Prisma writes it, and the Location in two columns. */
export function refuelingData({ location, ...input }: RefuelingInput) {
    return {
        ...input,
        dateTime: toDbDateTime(input.dateTime),
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null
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
    const history = await loadOdometerHistory(
        tx,
        vehicleId,
        refuelingId === null ? null : { kind: OdometerRecordKind.REFUELING, id: refuelingId }
    );
    const conflict = findOdometerConflict(input, history);
    if (conflict) {
        throw new RefuelingsError(RefuelingsErrorCode[`ODOMETER_${conflict.bound}`], conflict.record);
    }
}

/** Records a Refueling for one of the User's Vehicles. */
export async function createRefueling(actor: SessionUser, vehicleId: string, input: RefuelingInput, now: string): Promise<{ id: string }> {
    return db.$transaction(async (tx) => {
        await lockOwnVehicleOrThrow(tx, actor, vehicleId, vehicleNotFound);
        await checkRefueling(tx, vehicleId, input, null);
        return tx.refueling.create({
            data: { ...refuelingData(input), vehicleId, createdAt: toDbDateTime(now), updatedAt: toDbDateTime(now) },
            select: { id: true }
        });
    });
}

/** Replaces the values of one of the User's Refuelings, with the same checks as a new one. Its Vehicle stays the same. */
export async function updateRefueling(actor: SessionUser, refuelingId: string, input: RefuelingInput, now: string): Promise<void> {
    await changeOwnRecord(
        actor,
        () => db.refueling.findFirst({ where: { id: refuelingId, ...ofOwnVehicle(actor) }, select: { vehicleId: true } }),
        refuelingNotFound,
        async (tx, vehicleId) => {
            await checkRefueling(tx, vehicleId, input, refuelingId);
            return tx.refueling.updateMany({
                where: { id: refuelingId, vehicleId },
                data: { ...refuelingData(input), updatedAt: toDbDateTime(now) }
            });
        }
    );
}

/** Deletes one of the User's Refuelings. Deleting a record cannot break the odometer history, so nothing is checked. */
export async function deleteRefueling(actor: SessionUser, refuelingId: string): Promise<void> {
    const { count } = await db.refueling.deleteMany({ where: { id: refuelingId, ...ofOwnVehicle(actor) } });
    if (count === 0) {
        throw refuelingNotFound();
    }
}
