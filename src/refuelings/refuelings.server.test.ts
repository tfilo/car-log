import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Fuel, Role, UserState } from '../generated/prisma/client';
import { createVehicle } from '../vehicles/vehicles.server';
import { RefuelingsErrorCode } from './refuelings.errors';
import type { RefuelingInput } from './refuelings.schema';
import { createRefueling, deleteRefueling, listRefuelings, updateRefueling, vehicleFigures } from './refuelings.server';

const NOW = '2026-12-12T10:00:00';
const LATER = '2026-12-13T08:30:00';
const MISSING_ID = '0193a5e2-7c1d-7000-8000-000000000000';

async function createUser(username: string): Promise<SessionUser> {
    return db.user.create({
        data: {
            username,
            email: `${username}@example.com`,
            passwordHash: 'not-a-real-hash',
            passwordSetAt: toDbDateTime(NOW),
            role: Role.USER,
            state: UserState.ACTIVE,
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        },
        select: { id: true, username: true, email: true, role: true }
    });
}

async function createOctavia(owner: SessionUser, fuels: Fuel[] = [Fuel.PETROL, Fuel.LPG]): Promise<string> {
    const { id } = await createVehicle(
        owner,
        { manufacturer: 'Škoda', model: 'Octavia', fuels, firstRegistration: null, licensePlate: null, vin: null, colour: null },
        NOW
    );
    return id;
}

/** A Refueling of petrol on 1 March 2026 at 14:05, with any of its values changed. */
function refueling(change: Partial<RefuelingInput> = {}): RefuelingInput {
    return {
        fuel: Fuel.PETROL,
        amount: '40.5',
        totalCost: '65.20',
        odometer: 50120,
        dateTime: '2026-03-01T14:05:00',
        fullTank: true,
        missed: false,
        ...change
    };
}

async function listAll(owner: SessionUser, vehicleId: string, fuel: Fuel | null = null) {
    return listRefuelings(owner, { vehicleId, page: 0, pageSize: 100, fuel });
}

describe('createRefueling and listRefuelings', () => {
    it('records a Refueling and lists it with its Unit price', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);

        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);

        expect(await listAll(jana, vehicleId)).toEqual({
            total: 1,
            items: [
                {
                    id,
                    fuel: Fuel.PETROL,
                    amount: '40.500',
                    totalCost: '65.20',
                    unitPrice: '1.610',
                    odometer: 50120,
                    dateTime: '2026-03-01T14:05:00',
                    fullTank: true,
                    missed: false,
                    consumption: undefined
                }
            ]
        });
    });

    it('lists newest first, one page at a time, with the total over all pages', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        for (const [day, odometer] of [
            ['03', 1300],
            ['01', 1100],
            ['04', 1400],
            ['02', 1200],
            ['05', 1500]
        ] as const) {
            await createRefueling(jana, vehicleId, refueling({ dateTime: `2026-03-${day}T08:00:00`, odometer }), NOW);
        }

        const first = await listRefuelings(jana, { vehicleId, page: 0, pageSize: 2, fuel: null });
        const last = await listRefuelings(jana, { vehicleId, page: 2, pageSize: 2, fuel: null });

        expect(first.total).toBe(5);
        expect(first.items.map(({ odometer }) => odometer)).toEqual([1500, 1400]);
        expect(last.items.map(({ odometer }) => odometer)).toEqual([1100]);
    });

    it('lists only the Refuelings of one Fuel when filtered', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refueling({ fuel: Fuel.PETROL, dateTime: '2026-03-01T08:00:00', odometer: 1000 }), NOW);
        await createRefueling(jana, vehicleId, refueling({ fuel: Fuel.LPG, dateTime: '2026-03-02T08:00:00', odometer: 1100 }), NOW);

        const lpg = await listAll(jana, vehicleId, Fuel.LPG);

        expect(lpg.total).toBe(1);
        expect(lpg.items.map(({ fuel }) => fuel)).toEqual([Fuel.LPG]);
    });

    it('stores the creation time from `now`', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);

        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);

        expect(await db.refueling.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        });
    });

    it("refuses a Fuel that is not one of the Vehicle's Fuels", async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana, [Fuel.DIESEL]);

        await expect(createRefueling(jana, vehicleId, refueling({ fuel: Fuel.PETROL }), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.FUEL_NOT_ON_VEHICLE
        });
    });
});

describe('Consumption in the list', () => {
    it('gives each Refueling that ends a measured stretch its Consumption, also when the stretch starts on another page', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        for (const change of [
            { dateTime: '2026-03-01T08:00:00', odometer: 10_000 },
            { dateTime: '2026-03-02T08:00:00', odometer: 10_100, fuel: Fuel.LPG },
            { dateTime: '2026-03-05T08:00:00', odometer: 10_300, amount: '15.5', fullTank: false },
            { dateTime: '2026-03-10T08:00:00', odometer: 10_800, amount: '24.5' },
            { dateTime: '2026-03-15T08:00:00', odometer: 11_000, fuel: Fuel.LPG, amount: '18' },
            { dateTime: '2026-03-20T08:00:00', odometer: 11_400, amount: '30', missed: true }
        ]) {
            await createRefueling(jana, vehicleId, refueling(change), NOW);
        }

        const first = await listRefuelings(jana, { vehicleId, page: 0, pageSize: 3, fuel: null });
        const petrol = await listRefuelings(jana, { vehicleId, page: 1, pageSize: 1, fuel: Fuel.PETROL });

        // Newest first: a voided stretch (Missed refueling), then LPG's 18 l over 900 km, then petrol's 40 l over 800 km.
        expect(first.items.map(({ odometer, consumption }) => ({ odometer, consumption }))).toEqual([
            { odometer: 11_400, consumption: undefined },
            { odometer: 11_000, consumption: '2.00' },
            { odometer: 10_800, consumption: '5.00' }
        ]);
        expect(petrol.items.map(({ odometer, consumption }) => ({ odometer, consumption }))).toEqual([
            { odometer: 10_800, consumption: '5.00' }
        ]);
    });
});

describe('vehicleFigures', () => {
    async function recordMarch(owner: SessionUser, vehicleId: string) {
        for (const change of [
            { dateTime: '2026-02-25T08:00:00', odometer: 10_000, totalCost: '50' },
            { dateTime: '2026-03-02T08:00:00', odometer: 10_100, fuel: Fuel.LPG, totalCost: '20' },
            { dateTime: '2026-03-10T08:00:00', odometer: 10_600, amount: '30', totalCost: '45.50' },
            { dateTime: '2026-03-20T08:00:00', odometer: 11_000, fuel: Fuel.LPG, amount: '36', totalCost: '30' },
            { dateTime: '2026-04-05T08:00:00', odometer: 11_500, amount: '30', totalCost: '48' }
        ]) {
            await createRefueling(owner, vehicleId, refueling(change), NOW);
        }
    }

    it("gives a range's Consumption of each Fuel, labelled an estimate, and its Cost per 100 km over all Fuels", async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await recordMarch(jana, vehicleId);

        expect(await vehicleFigures(jana, vehicleId, { from: '2026-03-01', to: '2026-03-31' })).toEqual({
            estimate: true,
            consumption: [
                // Petrol's stretch from 25 February ends inside March, and LPG's 36 l over 900 km too.
                { fuel: Fuel.PETROL, amount: '30.000', km: 600, consumption: '5.00' },
                { fuel: Fuel.LPG, amount: '36.000', km: 900, consumption: '4.00' }
            ],
            // (20 + 45.50 + 30) / (11 000 − 10 000) × 100
            costPer100Km: '9.55'
        });
    });

    it('is no estimate on a Vehicle with one Fuel, and has no figures without any Refuelings', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana, [Fuel.DIESEL]);

        expect(await vehicleFigures(jana, vehicleId, { from: null, to: null })).toEqual({
            estimate: false,
            consumption: [],
            costPer100Km: null
        });
    });

    it("treats another User's Vehicle as if it did not exist", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const vehicleId = await createOctavia(jana);
        await recordMarch(jana, vehicleId);

        await expect(vehicleFigures(peter, vehicleId, { from: null, to: null })).rejects.toMatchObject({
            code: RefuelingsErrorCode.VEHICLE_NOT_FOUND
        });
        await expect(vehicleFigures(jana, MISSING_ID, { from: null, to: null })).rejects.toMatchObject({
            code: RefuelingsErrorCode.VEHICLE_NOT_FOUND
        });
    });
});

describe('Refueling uniqueness', () => {
    it('refuses a second Refueling of the same Vehicle, Fuel and date and time', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refueling(), NOW);

        await expect(createRefueling(jana, vehicleId, refueling({ amount: '10' }), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.DUPLICATE
        });
        expect((await listAll(jana, vehicleId)).total).toBe(1);
    });

    it('allows another Fuel at the same date and time, and the same Fuel a second later', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refueling(), NOW);

        await createRefueling(jana, vehicleId, refueling({ fuel: Fuel.LPG }), NOW);
        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-01T14:05:01' }), NOW);

        expect((await listAll(jana, vehicleId)).total).toBe(3);
    });

    it('allows the same Fuel and date and time on another Vehicle', async () => {
        const jana = await createUser('jana');
        const octavia = await createOctavia(jana);
        const fabia = await createOctavia(jana);
        await createRefueling(jana, octavia, refueling(), NOW);

        await createRefueling(jana, fabia, refueling(), NOW);

        expect((await listAll(jana, fabia)).total).toBe(1);
    });

    it('refuses an edit that makes a Refueling the same as another, and keeps a Refueling at its own date and time', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refueling(), NOW);
        const { id } = await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-02T09:00:00', odometer: 50500 }), NOW);

        await expect(updateRefueling(jana, id, refueling({ odometer: 50120 }), LATER)).rejects.toMatchObject({
            code: RefuelingsErrorCode.DUPLICATE
        });
        await updateRefueling(jana, id, refueling({ dateTime: '2026-03-02T09:00:00', odometer: 50500, amount: '30' }), LATER);

        expect((await listAll(jana, vehicleId)).items[0]).toMatchObject({ id, amount: '30.000' });
    });
});

describe('the odometer history', () => {
    /** Refuelings on 1 March at 50 120 km and on 10 March at 50 800 km. */
    async function twoRefuelings(owner: SessionUser, vehicleId: string) {
        const first = await createRefueling(owner, vehicleId, refueling(), NOW);
        const second = await createRefueling(owner, vehicleId, refueling({ dateTime: '2026-03-10T18:30:00', odometer: 50800 }), NOW);
        return { first: first.id, second: second.id };
    }

    it('accepts a Refueling inserted between two records, at either boundary', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await twoRefuelings(jana, vehicleId);

        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-05T12:00:00', odometer: 50120 }), NOW);
        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-06T12:00:00', odometer: 50500 }), NOW);
        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-07T12:00:00', odometer: 50800 }), NOW);

        expect((await listAll(jana, vehicleId)).total).toBe(5);
    });

    it('refuses a reading below the closest earlier record, and names that record', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await twoRefuelings(jana, vehicleId);

        await expect(
            createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-05T12:00:00', odometer: 50119 }), NOW)
        ).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_LOW,
            conflict: { kind: 'REFUELING', dateTime: '2026-03-01T14:05:00', odometer: 50120 }
        });
    });

    it('refuses a reading above the closest later record, and names that record', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await twoRefuelings(jana, vehicleId);

        await expect(
            createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-05T12:00:00', odometer: 50801 }), NOW)
        ).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_HIGH,
            conflict: { kind: 'REFUELING', dateTime: '2026-03-10T18:30:00', odometer: 50800 }
        });
    });

    it('checks the first and the latest record against only one neighbour', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await twoRefuelings(jana, vehicleId);

        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-02-01T08:00:00', odometer: 0 }), NOW);
        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-04-01T08:00:00', odometer: 9999999 }), NOW);
        await expect(
            createRefueling(jana, vehicleId, refueling({ dateTime: '2026-01-01T08:00:00', odometer: 1 }), NOW)
        ).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_HIGH,
            conflict: { dateTime: '2026-02-01T08:00:00', odometer: 0 }
        });
    });

    it('checks Refuelings of every Fuel together, and requires the same reading at the same date and time', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await twoRefuelings(jana, vehicleId);

        await expect(
            createRefueling(jana, vehicleId, refueling({ fuel: Fuel.LPG, dateTime: '2026-03-05T12:00:00', odometer: 50000 }), NOW)
        ).rejects.toMatchObject({ code: RefuelingsErrorCode.ODOMETER_TOO_LOW });
        await expect(createRefueling(jana, vehicleId, refueling({ fuel: Fuel.LPG, odometer: 50121 }), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_HIGH,
            conflict: { dateTime: '2026-03-01T14:05:00', odometer: 50120 }
        });
        await createRefueling(jana, vehicleId, refueling({ fuel: Fuel.LPG, odometer: 50120 }), NOW);
    });

    it("ignores another Vehicle's records", async () => {
        const jana = await createUser('jana');
        const octavia = await createOctavia(jana);
        const fabia = await createOctavia(jana);
        await twoRefuelings(jana, octavia);

        await createRefueling(jana, fabia, refueling({ dateTime: '2026-03-05T12:00:00', odometer: 10 }), NOW);
    });

    it('lets an edit keep or raise the reading without conflicting with the record itself', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { second } = await twoRefuelings(jana, vehicleId);

        await updateRefueling(jana, second, refueling({ dateTime: '2026-03-10T18:30:00', odometer: 50800 }), LATER);
        await updateRefueling(jana, second, refueling({ dateTime: '2026-03-10T18:30:00', odometer: 60000 }), LATER);

        expect((await listAll(jana, vehicleId)).items[0]).toMatchObject({ id: second, odometer: 60000 });
    });

    it('refuses an edit that raises a reading above the next record, and changes nothing', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { first } = await twoRefuelings(jana, vehicleId);

        await expect(updateRefueling(jana, first, refueling({ odometer: 50801, amount: '1' }), LATER)).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_HIGH,
            conflict: { dateTime: '2026-03-10T18:30:00', odometer: 50800 }
        });
        expect((await listAll(jana, vehicleId)).items[1]).toMatchObject({ id: first, odometer: 50120, amount: '40.500' });
    });

    it('checks an edit that moves a Refueling to another date and time against its new neighbours', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { first } = await twoRefuelings(jana, vehicleId);

        await expect(updateRefueling(jana, first, refueling({ dateTime: '2026-03-11T08:00:00' }), LATER)).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_LOW,
            conflict: { dateTime: '2026-03-10T18:30:00', odometer: 50800 }
        });
        await updateRefueling(jana, first, refueling({ dateTime: '2026-03-11T08:00:00', odometer: 51000 }), LATER);

        expect((await listAll(jana, vehicleId)).items[0]).toMatchObject({ id: first, dateTime: '2026-03-11T08:00:00' });
    });
});

describe('updateRefueling and deleteRefueling', () => {
    it('replaces every value and keeps the creation time', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);
        const changed = refueling({
            fuel: Fuel.LPG,
            amount: '30.125',
            totalCost: '25',
            odometer: 50200,
            dateTime: '2026-03-02T07:00:00',
            fullTank: false,
            missed: true
        });

        await updateRefueling(jana, id, changed, LATER);

        expect((await listAll(jana, vehicleId)).items).toEqual([
            { ...changed, id, amount: '30.125', totalCost: '25.00', unitPrice: '0.830' }
        ]);
        expect(await db.refueling.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(LATER)
        });
    });

    it('deletes a Refueling, and refuses to delete it again', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);

        await deleteRefueling(jana, id);

        expect((await listAll(jana, vehicleId)).total).toBe(0);
        await expect(deleteRefueling(jana, id)).rejects.toMatchObject({ code: RefuelingsErrorCode.REFUELING_NOT_FOUND });
    });

    it('refuses to edit a Refueling that was deleted', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);
        await deleteRefueling(jana, id);

        await expect(updateRefueling(jana, id, refueling(), LATER)).rejects.toMatchObject({
            code: RefuelingsErrorCode.REFUELING_NOT_FOUND
        });
    });
});

describe('ownership', () => {
    it("treats another User's Vehicle as if it did not exist", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const vehicleId = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refueling(), NOW);

        await expect(listAll(peter, vehicleId)).rejects.toMatchObject({ code: RefuelingsErrorCode.VEHICLE_NOT_FOUND });
        await expect(createRefueling(peter, vehicleId, refueling({ dateTime: '2026-04-01T08:00:00' }), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.VEHICLE_NOT_FOUND
        });
        expect((await listAll(jana, vehicleId)).total).toBe(1);
    });

    it("treats another User's Refueling as if it did not exist, and leaves it unchanged", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);

        await expect(updateRefueling(peter, id, refueling({ amount: '1' }), LATER)).rejects.toMatchObject({
            code: RefuelingsErrorCode.REFUELING_NOT_FOUND
        });
        await expect(deleteRefueling(peter, id)).rejects.toMatchObject({ code: RefuelingsErrorCode.REFUELING_NOT_FOUND });
        expect((await listAll(jana, vehicleId)).items).toEqual([expect.objectContaining({ id, amount: '40.500' })]);
    });

    it('refuses a Vehicle or Refueling that does not exist', async () => {
        const jana = await createUser('jana');

        await expect(listAll(jana, MISSING_ID)).rejects.toMatchObject({ code: RefuelingsErrorCode.VEHICLE_NOT_FOUND });
        await expect(createRefueling(jana, MISSING_ID, refueling(), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.VEHICLE_NOT_FOUND
        });
        await expect(updateRefueling(jana, MISSING_ID, refueling(), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.REFUELING_NOT_FOUND
        });
    });
});
