import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Fuel, Role, UserState } from '../generated/prisma/client';
import { VehiclesErrorCode } from './vehicles.errors';
import { createVehicle, deleteVehicle, getVehicle, listVehicles, updateVehicle } from './vehicles.server';
import type { VehicleInput } from './vehicles.schema';

const NOW = '2026-12-12T10:00:00';

async function createUser(username: string, role: Role = Role.USER): Promise<SessionUser> {
    return db.user.create({
        data: {
            username,
            email: `${username}@example.com`,
            passwordHash: 'not-a-real-hash',
            passwordSetAt: toDbDateTime(NOW),
            role,
            state: UserState.ACTIVE,
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        },
        select: { id: true, username: true, email: true, role: true }
    });
}

/** A Refueling, written straight to the database until Refuelings have their own services. */
async function addRefueling(vehicleId: string, fuel: Fuel, dateTime = NOW) {
    await db.refueling.create({
        data: {
            vehicleId,
            fuel,
            amount: '40.5',
            totalCost: '65.20',
            odometer: 120000,
            dateTime: toDbDateTime(dateTime),
            fullTank: true,
            missed: false,
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        }
    });
}

const LATER = '2026-12-13T08:30:00';

const octavia: VehicleInput = {
    manufacturer: 'Škoda',
    model: 'Octavia',
    fuels: [Fuel.DIESEL],
    firstRegistration: null,
    licensePlate: 'BA123XY',
    vin: null,
    colour: null
};

describe('createVehicle and listVehicles', () => {
    it("adds a Vehicle to the User's list", async () => {
        const jana = await createUser('jana');

        const { id } = await createVehicle(jana, octavia, NOW);

        expect(await listVehicles(jana)).toEqual([
            { id, manufacturer: 'Škoda', model: 'Octavia', licensePlate: 'BA123XY', fuels: [Fuel.DIESEL], pictureId: null }
        ]);
    });
});

describe('getVehicle', () => {
    it('returns every detail of the Vehicle, with its Fuels in the order of the fixed list', async () => {
        const jana = await createUser('jana');
        const { id } = await createVehicle(
            jana,
            {
                manufacturer: 'Toyota',
                model: 'Prius',
                fuels: [Fuel.ELECTRICITY, Fuel.PETROL],
                firstRegistration: '2019-03-05',
                licensePlate: 'KE456AB',
                vin: 'JTDKN3DP2D3012345',
                colour: 'strieborná'
            },
            NOW
        );

        expect(await getVehicle(jana, id)).toEqual({
            id,
            manufacturer: 'Toyota',
            model: 'Prius',
            fuels: [Fuel.PETROL, Fuel.ELECTRICITY],
            firstRegistration: '2019-03-05',
            licensePlate: 'KE456AB',
            vin: 'JTDKN3DP2D3012345',
            colour: 'strieborná',
            pictureId: null
        });
    });

    it('refuses a Vehicle that does not exist', async () => {
        const jana = await createUser('jana');

        await expect(getVehicle(jana, '0193a5e2-7c1d-7000-8000-000000000000')).rejects.toMatchObject({
            code: VehiclesErrorCode.VEHICLE_NOT_FOUND
        });
    });
});

describe('updateVehicle', () => {
    it("replaces the Vehicle's details and Fuels", async () => {
        const jana = await createUser('jana');
        const { id } = await createVehicle(jana, { ...octavia, fuels: [Fuel.PETROL, Fuel.LPG] }, NOW);
        const changed: VehicleInput = {
            manufacturer: 'Škoda',
            model: 'Octavia Combi',
            fuels: [Fuel.PETROL, Fuel.CNG],
            firstRegistration: '2018-06-01',
            licensePlate: null,
            vin: 'TMBJJ7NE8J0123456',
            colour: 'modrá'
        };

        await updateVehicle(jana, id, changed, LATER);

        expect(await getVehicle(jana, id)).toEqual({ id, ...changed, pictureId: null });
        expect(await db.vehicle.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(LATER)
        });
    });

    it('removes a Fuel that no Refueling uses, and keeps one that Refuelings use', async () => {
        const jana = await createUser('jana');
        const { id } = await createVehicle(jana, { ...octavia, fuels: [Fuel.PETROL, Fuel.LPG] }, NOW);
        await addRefueling(id, Fuel.PETROL);

        await updateVehicle(jana, id, { ...octavia, fuels: [Fuel.PETROL] }, LATER);

        expect((await getVehicle(jana, id)).fuels).toEqual([Fuel.PETROL]);
    });

    it('refuses to remove a Fuel that a Refueling uses, and changes nothing', async () => {
        const jana = await createUser('jana');
        const { id } = await createVehicle(jana, { ...octavia, fuels: [Fuel.PETROL, Fuel.LPG] }, NOW);
        await addRefueling(id, Fuel.LPG);

        await expect(updateVehicle(jana, id, { ...octavia, model: 'Fabia', fuels: [Fuel.PETROL] }, LATER)).rejects.toMatchObject({
            code: VehiclesErrorCode.FUEL_IN_USE
        });
        expect(await getVehicle(jana, id)).toMatchObject({ model: 'Octavia', fuels: [Fuel.PETROL, Fuel.LPG] });
    });

    it('refuses a Vehicle that does not exist', async () => {
        const jana = await createUser('jana');

        await expect(updateVehicle(jana, '0193a5e2-7c1d-7000-8000-000000000000', octavia, LATER)).rejects.toMatchObject({
            code: VehiclesErrorCode.VEHICLE_NOT_FOUND
        });
    });
});

describe('deleteVehicle', () => {
    it('deletes the Vehicle and, through the database, its Fuels and Refuelings', async () => {
        const jana = await createUser('jana');
        const { id } = await createVehicle(jana, { ...octavia, fuels: [Fuel.PETROL, Fuel.LPG] }, NOW);
        const kept = await createVehicle(jana, { ...octavia, model: 'Fabia', fuels: [Fuel.PETROL] }, NOW);
        await addRefueling(id, Fuel.PETROL);
        await addRefueling(id, Fuel.LPG);
        await addRefueling(kept.id, Fuel.PETROL);

        await deleteVehicle(jana, id);

        expect((await listVehicles(jana)).map((vehicle) => vehicle.id)).toEqual([kept.id]);
        expect(await db.vehicleFuel.count({ where: { vehicleId: id } })).toBe(0);
        expect(await db.refueling.count({ where: { vehicleId: id } })).toBe(0);
        expect(await db.refueling.count({ where: { vehicleId: kept.id } })).toBe(1);
    });

    it('refuses a Vehicle that was already deleted', async () => {
        const jana = await createUser('jana');
        const { id } = await createVehicle(jana, octavia, NOW);
        await deleteVehicle(jana, id);

        await expect(deleteVehicle(jana, id)).rejects.toMatchObject({ code: VehiclesErrorCode.VEHICLE_NOT_FOUND });
    });

    it('goes with its User when an Admin deletes the User, Refuelings included', async () => {
        const jana = await createUser('jana');
        const { id } = await createVehicle(jana, octavia, NOW);
        await addRefueling(id, Fuel.DIESEL);

        await db.user.delete({ where: { id: jana.id } });

        expect(await db.vehicle.count()).toBe(0);
        expect(await db.refueling.count()).toBe(0);
    });
});

describe('ownership', () => {
    it.each([
        ['another User', Role.USER],
        ['an Admin', Role.ADMIN]
    ])("keeps a User's Vehicles away from %s", async (_, role) => {
        const jana = await createUser('jana');
        const other = await createUser('peter', role);
        const { id } = await createVehicle(jana, octavia, NOW);

        expect(await listVehicles(other)).toEqual([]);
        await expect(getVehicle(other, id)).rejects.toMatchObject({ code: VehiclesErrorCode.VEHICLE_NOT_FOUND });
        await expect(updateVehicle(other, id, { ...octavia, model: 'Fabia' }, LATER)).rejects.toMatchObject({
            code: VehiclesErrorCode.VEHICLE_NOT_FOUND
        });
        await expect(deleteVehicle(other, id)).rejects.toMatchObject({ code: VehiclesErrorCode.VEHICLE_NOT_FOUND });
        expect(await getVehicle(jana, id)).toMatchObject({ model: 'Octavia' });
    });

    it("lists only the User's own Vehicles, by manufacturer and model name in Slovak order, ignoring letter case", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const fabia = await createVehicle(jana, { ...octavia, model: 'Fabia' }, NOW);
        await createVehicle(peter, { ...octavia, model: 'Kodiaq' }, NOW);
        const passat = await createVehicle(jana, { ...octavia, manufacturer: 'Volkswagen', model: 'Passat' }, NOW);
        const ibiza = await createVehicle(jana, { ...octavia, manufacturer: 'seat', model: 'Ibiza' }, NOW);
        const octaviaId = await createVehicle(jana, octavia, NOW);
        const subaru = await createVehicle(jana, { ...octavia, manufacturer: 'Subaru', model: 'Forester' }, NOW);

        expect((await listVehicles(jana)).map(({ id }) => id)).toEqual([ibiza.id, subaru.id, fabia.id, octaviaId.id, passat.id]);
    });
});
