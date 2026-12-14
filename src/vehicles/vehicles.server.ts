import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { fromDbDate, toDbDate, toDbDateTime } from '../date-time.server';
import { Prisma, type Fuel } from '../generated/prisma/client';
import { FUELS } from './fuel';
import { deletePictures, readPicture, storePicture } from './vehicle-picture.server';
import { VehiclesError, VehiclesErrorCode } from './vehicles.errors';
import type { PictureId, PictureSize, VehicleInput } from './vehicles.schema';

// Every query here is limited to the acting User's own Vehicles. Nobody else, an Admin included, can see or change them.

/** One card on the Vozidlá page. */
export type VehicleListItem = {
    id: string;
    manufacturer: string;
    model: string;
    licensePlate: string | null;
    fuels: Fuel[];
    /** The Vehicle's profile picture, or null for none. */
    pictureId: PictureId | null;
};

/** The database column as its own type: only `storePicture` ever writes a picture id to it. */
function asPictureId(pictureId: string | null): PictureId | null {
    return pictureId as PictureId | null;
}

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
        select: { id: true, manufacturer: true, model: true, licensePlate: true, pictureId: true, fuels: { select: { fuel: true } } },
        // uuidv7 ids grow with time; the database's own collation would put Š after Z, so names are sorted below.
        orderBy: { id: 'asc' }
    });
    return vehicles
        .map((vehicle) => ({ ...vehicle, pictureId: asPictureId(vehicle.pictureId), fuels: sortFuels(vehicle.fuels) }))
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
export type VehicleDetail = VehicleInput & { id: string; pictureId: PictureId | null };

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
            pictureId: true,
            fuels: { select: { fuel: true } }
        }
    });
    if (!vehicle) {
        throw new VehiclesError(VehiclesErrorCode.VEHICLE_NOT_FOUND);
    }
    return {
        ...vehicle,
        pictureId: asPictureId(vehicle.pictureId),
        fuels: sortFuels(vehicle.fuels),
        firstRegistration: vehicle.firstRegistration === null ? null : fromDbDate(vehicle.firstRegistration)
    };
}

/**
 * Locks one of the User's Vehicles for the rest of the transaction, and says whether the User has it. Every change to a
 * Vehicle's Fuels or to its odometer history takes this lock first, so that two changes made at once cannot together
 * break a rule that each checked on its own: a Fuel removed while a new Refueling uses it, a duplicate Refueling, or
 * Odometer readings out of order.
 */
export async function lockOwnVehicle(tx: Prisma.TransactionClient, actor: SessionUser, vehicleId: string): Promise<boolean> {
    const [vehicle] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Vehicle" WHERE id = ${vehicleId}::uuid AND "userId" = ${actor.id}::uuid FOR UPDATE`;
    return vehicle !== undefined;
}

/**
 * Replaces the details and Fuels of one of the User's Vehicles. A Fuel that one of its Refuelings uses cannot be
 * removed: the whole change is then refused.
 */
export async function updateVehicle(actor: SessionUser, vehicleId: string, input: VehicleInput, now: string): Promise<void> {
    await db.$transaction(async (tx) => {
        // Someone else's Vehicle is refused as if it did not exist.
        if (!(await lockOwnVehicle(tx, actor, vehicleId))) {
            throw new VehiclesError(VehiclesErrorCode.VEHICLE_NOT_FOUND);
        }
        const removed = { vehicleId, fuel: { notIn: input.fuels } };
        if ((await tx.refueling.count({ where: removed })) > 0) {
            throw new VehiclesError(VehiclesErrorCode.FUEL_IN_USE);
        }
        await tx.vehicleFuel.deleteMany({ where: removed });
        await tx.vehicleFuel.createMany({ data: input.fuels.map((fuel) => ({ vehicleId, fuel })), skipDuplicates: true });
        await tx.vehicle.update({ where: { id: vehicleId }, data: { ...vehicleData(input), updatedAt: toDbDateTime(now) } });
    });
}

/**
 * Deletes the Vehicles `condition` selects. Returns how many it deleted and the ids of their pictures, for deleting the
 * files afterwards.
 */
async function deleteVehiclesReturningPictures(
    client: Prisma.TransactionClient,
    condition: Prisma.Sql
): Promise<{ count: number; pictureIds: PictureId[] }> {
    const deleted = await client.$queryRaw<
        { pictureId: PictureId | null }[]
    >`DELETE FROM "Vehicle" WHERE ${condition} RETURNING "pictureId"`;
    return { count: deleted.length, pictureIds: deleted.flatMap(({ pictureId }) => (pictureId ? [pictureId] : [])) };
}

/**
 * Deletes one of the User's Vehicles and, through the database's cascading deletes, everything that belongs to it.
 * Its picture files are deleted once the Vehicle is gone.
 */
export async function deleteVehicle(actor: SessionUser, vehicleId: string): Promise<void> {
    const { count, pictureIds } = await deleteVehiclesReturningPictures(
        db,
        Prisma.sql`id = ${vehicleId}::uuid AND "userId" = ${actor.id}::uuid`
    );
    if (count === 0) {
        throw new VehiclesError(VehiclesErrorCode.VEHICLE_NOT_FOUND);
    }
    await deletePictures(pictureIds);
}

/**
 * Deletes all of a User's Vehicles inside the caller's transaction, as part of deleting the User. Returns the step that
 * deletes their picture files, for the caller to run once the transaction is committed. Deleting the Vehicles here,
 * rather than through the cascade from the User, also catches a picture that a change still in progress sets just before.
 */
export async function deleteUserVehicles(tx: Prisma.TransactionClient, userId: string): Promise<() => Promise<void>> {
    const { pictureIds } = await deleteVehiclesReturningPictures(tx, Prisma.sql`"userId" = ${userId}::uuid`);
    return () => deletePictures(pictureIds);
}

/**
 * Points one of the User's Vehicles at `pictureId` (null for none), and returns the picture it had before.
 * Someone else's Vehicle is refused as if it did not exist.
 */
async function swapPicture(actor: SessionUser, vehicleId: string, pictureId: PictureId | null, now: string): Promise<PictureId | null> {
    return db.$transaction(async (tx) => {
        const [vehicle] = await tx.$queryRaw<{ pictureId: PictureId | null }[]>`
            SELECT "pictureId" FROM "Vehicle" WHERE id = ${vehicleId}::uuid AND "userId" = ${actor.id}::uuid FOR UPDATE`;
        if (!vehicle) {
            throw new VehiclesError(VehiclesErrorCode.VEHICLE_NOT_FOUND);
        }
        await tx.vehicle.update({ where: { id: vehicleId }, data: { pictureId, updatedAt: toDbDateTime(now) } });
        return vehicle.pictureId;
    });
}

/**
 * Sets the profile picture of one of the User's Vehicles: the upload is turned upright, stripped of all metadata and
 * stored as WebP in a large and a small size, each limited on its longer side, never enlarged. The files of the
 * picture it replaces are deleted.
 */
export async function setVehiclePicture(actor: SessionUser, vehicleId: string, upload: Blob, now: string): Promise<void> {
    // Checked before the costly processing too, so nobody can make the server process pictures for someone else's Vehicle.
    if (!(await db.vehicle.findFirst({ where: { id: vehicleId, userId: actor.id }, select: { id: true } }))) {
        throw new VehiclesError(VehiclesErrorCode.VEHICLE_NOT_FOUND);
    }
    const pictureId = await storePicture(upload);
    let previous: PictureId | null;
    try {
        previous = await swapPicture(actor, vehicleId, pictureId, now);
    } catch (error) {
        await deletePictures([pictureId]);
        throw error;
    }
    await deletePictures(previous ? [previous] : []);
}

/** Removes the profile picture of one of the User's Vehicles and deletes its files. */
export async function removeVehiclePicture(actor: SessionUser, vehicleId: string, now: string): Promise<void> {
    const previous = await swapPicture(actor, vehicleId, null, now);
    await deletePictures(previous ? [previous] : []);
}

/**
 * One size of a picture of one of the User's Vehicles, as WebP bytes. A picture of someone else's Vehicle, or one that
 * is no longer any Vehicle's, is refused as if it did not exist.
 */
export async function readVehiclePicture(actor: SessionUser, pictureId: PictureId, size: PictureSize): Promise<Buffer> {
    const vehicle = await db.vehicle.findFirst({ where: { pictureId, userId: actor.id }, select: { id: true } });
    const picture = vehicle ? await readPicture(pictureId, size) : null;
    if (!picture) {
        throw new VehiclesError(VehiclesErrorCode.PICTURE_NOT_FOUND);
    }
    return picture;
}
