// Who owns a Vehicle. A Vehicle, and everything that belongs to it, is its User's alone: nobody else, an Admin included,
// can see or change it. Every service over Vehicle data checks that through this module, and refuses someone else's
// Vehicle or record exactly as one that does not exist. Each caller brings its own refusal, a function that creates the
// domain error of its feature.
// Only listing a User's Vehicles and adding one (`listVehicles`, `createVehicle`, Import) set `userId` themselves.
import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { Prisma } from '../generated/prisma/client';

/** Selects the actor's own Vehicles, for a caller that looks one up by something other than its id. */
export function ownVehiclesWhere(actor: SessionUser) {
    return { userId: actor.id } satisfies Prisma.VehicleWhereInput;
}

/** Selects a Vehicle only if it is the actor's. */
export function ownVehicleWhere(actor: SessionUser, vehicleId: string) {
    return { id: vehicleId, ...ownVehiclesWhere(actor) } satisfies Prisma.VehicleWhereInput;
}

/** The same condition as `ownVehicleWhere`, for raw SQL on the "Vehicle" table. */
export function ownVehicleSql(actor: SessionUser, vehicleId: string): Prisma.Sql {
    return Prisma.sql`id = ${vehicleId}::uuid AND "userId" = ${actor.id}::uuid`;
}

/**
 * Selects only records (Refuelings, Expenses, Categories) that belong to one of the actor's Vehicles. The caller adds
 * its own `id` or `vehicleId`.
 */
export function ofOwnVehicle(actor: SessionUser) {
    return { vehicle: ownVehiclesWhere(actor) };
}

/** Reads what `select` asks for of one of the actor's Vehicles, or throws `refusal()` when the actor has no such Vehicle. */
export async function findOwnVehicleOrThrow<Select extends Prisma.VehicleSelect>(
    client: Prisma.TransactionClient,
    actor: SessionUser,
    vehicleId: string,
    select: Select,
    refusal: () => Error
): Promise<Prisma.VehicleGetPayload<{ select: Select }>> {
    const vehicle = await client.vehicle.findFirst({ where: ownVehicleWhere(actor, vehicleId), select });
    if (!vehicle) {
        throw refusal();
    }
    return vehicle;
}

/**
 * Locks one of the User's Vehicles for the rest of the transaction, and says whether the User has it. Every change to a
 * Vehicle's Fuels or to its odometer history takes this lock first, so that two changes made at once cannot together
 * break a rule that each checked on its own: a Fuel removed while a new Refueling uses it, a duplicate Refueling, or
 * Odometer readings out of order.
 */
export async function lockOwnVehicle(tx: Prisma.TransactionClient, actor: SessionUser, vehicleId: string): Promise<boolean> {
    const [vehicle] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Vehicle" WHERE ${ownVehicleSql(actor, vehicleId)} FOR UPDATE`;
    return vehicle !== undefined;
}

/** Locks one of the actor's Vehicles as `lockOwnVehicle` does, or throws `refusal()` when the actor has no such Vehicle. */
export async function lockOwnVehicleOrThrow(
    tx: Prisma.TransactionClient,
    actor: SessionUser,
    vehicleId: string,
    refusal: () => Error
): Promise<void> {
    if (!(await lockOwnVehicle(tx, actor, vehicleId))) {
        throw refusal();
    }
}

/**
 * Changes or deletes a record (a Refueling, an Expense, a Category) of one of the actor's Vehicles, in a transaction
 * that holds the Vehicle's lock. Someone else's record, or one deleted in the meantime, is refused with `refusal()` as
 * if it did not exist, and nothing is saved.
 *
 * - `findRecord` reads the record's `vehicleId`, limited to the actor's own Vehicles with `ofOwnVehicle`.
 * - `change` runs the caller's checks and then its write, an `updateMany` or `deleteMany` limited to the record's id
 *   and `vehicleId`, and returns the write's count: deleting a Refueling or an Expense takes no lock, so the record may
 *   be gone by then.
 */
export async function changeOwnRecord(
    actor: SessionUser,
    findRecord: () => Promise<{ vehicleId: string } | null>,
    refusal: () => Error,
    change: (tx: Prisma.TransactionClient, vehicleId: string) => Promise<{ count: number }>
): Promise<void> {
    const record = await findRecord();
    if (!record) {
        throw refusal();
    }
    const { vehicleId } = record;
    await db.$transaction(async (tx) => {
        // The Vehicle, and with it the record, may have been deleted since it was read.
        await lockOwnVehicleOrThrow(tx, actor, vehicleId, refusal);
        const { count } = await change(tx, vehicleId);
        if (count === 0) {
            throw refusal();
        }
    });
}
