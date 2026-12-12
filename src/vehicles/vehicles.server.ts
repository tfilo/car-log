import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { fromDbDate, toDbDate, toDbDateTime } from '../date-time.server';
import type { Fuel, Prisma } from '../generated/prisma/client';
import { FUELS } from './fuel';
import { VehiclesError, VehiclesErrorCode } from './vehicles.errors';
import type { VehicleInput } from './vehicles.schema';

// Every query here is limited to the acting User's own Vehicles. Nobody else, an Admin included, can see or change them.

/** One card on the Vozidlá page. */
export type VehicleListItem = {
    id: string;
    manufacturer: string;
    model: string;
    licensePlate: string | null;
    fuels: Fuel[];
};

/** Fuels in the order of the fixed list, whatever order the database returns them in. */
function sortFuels(fuels: { fuel: Fuel }[]): Fuel[] {
    return fuels.map(({ fuel }) => fuel).sort((a, b) => FUELS.indexOf(a) - FUELS.indexOf(b));
}

/**
 * Alphabetical order ignoring letter case and accents, so S and Š count as the same letter: Seat, Škoda, Subaru.
 * Not the Slovak collation, which sorts Š as its own letter after S. A fixed locale keeps the order the same on any server.
 */
const byName = new Intl.Collator('en', { sensitivity: 'base' });

/** The User's Vehicles, by manufacturer and then model name, oldest first among equal names. */
export async function listVehicles(actor: SessionUser): Promise<VehicleListItem[]> {
    const vehicles = await db.vehicle.findMany({
        where: { userId: actor.id },
        select: { id: true, manufacturer: true, model: true, licensePlate: true, fuels: { select: { fuel: true } } },
        // uuidv7 ids grow with time; the database's own collation would put Š after Z, so names are sorted below.
        orderBy: { id: 'asc' }
    });
    return vehicles
        .map((vehicle) => ({ ...vehicle, fuels: sortFuels(vehicle.fuels) }))
        .sort((a, b) => byName.compare(a.manufacturer, b.manufacturer) || byName.compare(a.model, b.model));
}

/** The stored form of a Vehicle's details, other than its Fuels. */
function vehicleData(input: VehicleInput) {
    return {
        manufacturer: input.manufacturer,
        model: input.model,
        firstRegistration: input.firstRegistration === null ? null : toDbDate(input.firstRegistration),
        licensePlate: input.licensePlate,
        vin: input.vin,
        colour: input.colour
    };
}

/** Adds a Vehicle with its Fuels to the User's Vehicles. */
export async function createVehicle(actor: SessionUser, input: VehicleInput, now: string): Promise<{ id: string }> {
    return db.vehicle.create({
        data: {
            ...vehicleData(input),
            userId: actor.id,
            createdAt: toDbDateTime(now),
            updatedAt: toDbDateTime(now),
            fuels: { create: input.fuels.map((fuel) => ({ fuel })) }
        },
        select: { id: true }
    });
}

/** Every detail of one Vehicle, as its edit page shows them. */
export type VehicleDetail = VehicleInput & { id: string };

/** One of the User's Vehicles. Someone else's is refused as if it did not exist. */
export async function getVehicle(actor: SessionUser, vehicleId: string): Promise<VehicleDetail> {
    const vehicle = await db.vehicle.findFirst({
        where: { id: vehicleId, userId: actor.id },
        select: {
            id: true,
            manufacturer: true,
            model: true,
            firstRegistration: true,
            licensePlate: true,
            vin: true,
            colour: true,
            fuels: { select: { fuel: true } }
        }
    });
    if (!vehicle) {
        throw new VehiclesError(VehiclesErrorCode.VEHICLE_NOT_FOUND);
    }
    return {
        ...vehicle,
        fuels: sortFuels(vehicle.fuels),
        firstRegistration: vehicle.firstRegistration === null ? null : fromDbDate(vehicle.firstRegistration)
    };
}

/**
 * Locks one of the User's Vehicles for the rest of the transaction, so a change to its Fuels and a new Refueling that
 * uses one of them cannot both succeed. Someone else's Vehicle is refused as if it did not exist.
 * The Refueling services (#12) must take this lock before they add a Refueling.
 */
async function lockVehicle(tx: Prisma.TransactionClient, actor: SessionUser, vehicleId: string): Promise<void> {
    const [vehicle] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Vehicle" WHERE id = ${vehicleId}::uuid AND "userId" = ${actor.id}::uuid FOR UPDATE`;
    if (!vehicle) {
        throw new VehiclesError(VehiclesErrorCode.VEHICLE_NOT_FOUND);
    }
}

/**
 * Replaces the details and Fuels of one of the User's Vehicles. A Fuel that one of its Refuelings uses cannot be
 * removed: the whole change is then refused.
 */
export async function updateVehicle(actor: SessionUser, vehicleId: string, input: VehicleInput, now: string): Promise<void> {
    await db.$transaction(async (tx) => {
        await lockVehicle(tx, actor, vehicleId);
        const removed = { vehicleId, fuel: { notIn: input.fuels } };
        if ((await tx.refueling.count({ where: removed })) > 0) {
            throw new VehiclesError(VehiclesErrorCode.FUEL_IN_USE);
        }
        await tx.vehicleFuel.deleteMany({ where: removed });
        await tx.vehicleFuel.createMany({ data: input.fuels.map((fuel) => ({ vehicleId, fuel })), skipDuplicates: true });
        await tx.vehicle.update({ where: { id: vehicleId }, data: { ...vehicleData(input), updatedAt: toDbDateTime(now) } });
    });
}

/** Deletes one of the User's Vehicles and, through the database's cascading deletes, everything that belongs to it. */
export async function deleteVehicle(actor: SessionUser, vehicleId: string): Promise<void> {
    const { count } = await db.vehicle.deleteMany({ where: { id: vehicleId, userId: actor.id } });
    if (count === 0) {
        throw new VehiclesError(VehiclesErrorCode.VEHICLE_NOT_FOUND);
    }
}
