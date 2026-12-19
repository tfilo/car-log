import { describe, expect, it } from 'vitest';
import { expectOneSucceeded, expectSucceededOrRefused, raceForVehicle } from '../../test/race';
import { createTestUser } from '../../test/test-user';
import { createTestVehicle } from '../../test/test-vehicle';
import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Fuel } from '../generated/prisma/client';
import { VehiclesErrorCode } from '../vehicles/vehicles.errors';
import { deleteVehicle, getVehicle, updateVehicle } from '../vehicles/vehicles.server';
import type { VehicleInput } from '../vehicles/vehicles.schema';
import { RefuelingsErrorCode } from './refuelings.errors';
import type { RefuelingInput } from './refuelings.schema';
import { createRefueling, deleteRefueling, latestLocation, listRefuelings, updateRefueling } from './refuelings.server';

const NOW = '2026-12-12T10:00:00';
const LATER = '2026-12-13T08:30:00';
const MISSING_ID = '0193a5e2-7c1d-7000-8000-000000000000';

/** The details of a Škoda Octavia with these Fuels. */
function octavia(fuels: Fuel[]): VehicleInput {
    return { manufacturer: 'Škoda', model: 'Octavia', fuels, firstRegistration: null, licensePlate: null, vin: null, colour: null };
}

/** A Škoda Octavia with these Fuels: by default petrol and LPG, as most of these tests need. */
function createOctavia(owner: SessionUser, fuels: Fuel[] = [Fuel.PETROL, Fuel.LPG]): Promise<string> {
    return createTestVehicle(owner, NOW, { fuels });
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
        location: null,
        ...change
    };
}

async function listAll(owner: SessionUser, vehicleId: string, fuel: Fuel | null = null) {
    return listRefuelings(owner, { vehicleId, page: 0, pageSize: 100, fuel });
}

describe('createRefueling and listRefuelings', () => {
    it('records a Refueling and lists it with its Unit price', async () => {
        const jana = await createTestUser('jana', NOW);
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
        const jana = await createTestUser('jana', NOW);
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
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refueling({ fuel: Fuel.PETROL, dateTime: '2026-03-01T08:00:00', odometer: 1000 }), NOW);
        await createRefueling(jana, vehicleId, refueling({ fuel: Fuel.LPG, dateTime: '2026-03-02T08:00:00', odometer: 1100 }), NOW);

        const lpg = await listAll(jana, vehicleId, Fuel.LPG);

        expect(lpg.total).toBe(1);
        expect(lpg.items.map(({ fuel }) => fuel)).toEqual([Fuel.LPG]);
    });

    it('stores the creation time from `now`', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);

        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);

        expect(await db.refueling.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        });
    });

    it("refuses a Fuel that is not one of the Vehicle's Fuels", async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana, [Fuel.DIESEL]);

        await expect(createRefueling(jana, vehicleId, refueling({ fuel: Fuel.PETROL }), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.FUEL_NOT_ON_VEHICLE
        });
    });
});

describe('Consumption in the list', () => {
    it('gives each Refueling that ends a measured stretch its Consumption, also when the stretch starts on another page', async () => {
        const jana = await createTestUser('jana', NOW);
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

describe('Refueling uniqueness', () => {
    it('refuses a second Refueling of the same Vehicle, Fuel and date and time', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refueling(), NOW);

        await expect(createRefueling(jana, vehicleId, refueling({ amount: '10' }), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.DUPLICATE
        });
        expect((await listAll(jana, vehicleId)).total).toBe(1);
    });

    it('allows another Fuel at the same date and time, and the same Fuel a second later', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refueling(), NOW);

        await createRefueling(jana, vehicleId, refueling({ fuel: Fuel.LPG }), NOW);
        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-01T14:05:01' }), NOW);

        expect((await listAll(jana, vehicleId)).total).toBe(3);
    });

    it('allows the same Fuel and date and time on another Vehicle', async () => {
        const jana = await createTestUser('jana', NOW);
        const octavia = await createOctavia(jana);
        const fabia = await createOctavia(jana);
        await createRefueling(jana, octavia, refueling(), NOW);

        await createRefueling(jana, fabia, refueling(), NOW);

        expect((await listAll(jana, fabia)).total).toBe(1);
    });

    it('refuses an edit that makes a Refueling the same as another, and keeps a Refueling at its own date and time', async () => {
        const jana = await createTestUser('jana', NOW);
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
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        await twoRefuelings(jana, vehicleId);

        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-05T12:00:00', odometer: 50120 }), NOW);
        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-06T12:00:00', odometer: 50500 }), NOW);
        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-07T12:00:00', odometer: 50800 }), NOW);

        expect((await listAll(jana, vehicleId)).total).toBe(5);
    });

    it('refuses a reading below the closest earlier record, and names that record', async () => {
        const jana = await createTestUser('jana', NOW);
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
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        await twoRefuelings(jana, vehicleId);

        await expect(
            createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-05T12:00:00', odometer: 50801 }), NOW)
        ).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_HIGH,
            conflict: { kind: 'REFUELING', dateTime: '2026-03-10T18:30:00', odometer: 50800 }
        });
    });

    it('names the highest earlier or the lowest later of several conflicting records, and among equal readings the nearest', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        for (const [dateTime, odometer] of [
            ['2026-03-01T08:00:00', 50100],
            ['2026-03-02T08:00:00', 50200],
            ['2026-03-03T08:00:00', 50200],
            ['2026-03-10T08:00:00', 50800],
            ['2026-03-11T08:00:00', 50800],
            ['2026-03-12T08:00:00', 50900]
        ] as const) {
            await createRefueling(jana, vehicleId, refueling({ dateTime, odometer }), NOW);
        }

        await expect(
            createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-05T12:00:00', odometer: 50000 }), NOW)
        ).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_LOW,
            conflict: { dateTime: '2026-03-03T08:00:00', odometer: 50200 }
        });
        await expect(
            createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-05T12:00:00', odometer: 51000 }), NOW)
        ).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_HIGH,
            conflict: { dateTime: '2026-03-10T08:00:00', odometer: 50800 }
        });
    });

    it('checks the first and the latest record against only one neighbour', async () => {
        const jana = await createTestUser('jana', NOW);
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
        const jana = await createTestUser('jana', NOW);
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
        const jana = await createTestUser('jana', NOW);
        const octavia = await createOctavia(jana);
        const fabia = await createOctavia(jana);
        await twoRefuelings(jana, octavia);

        await createRefueling(jana, fabia, refueling({ dateTime: '2026-03-05T12:00:00', odometer: 10 }), NOW);
    });

    it('lets an edit keep or raise the reading without conflicting with the record itself', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const { second } = await twoRefuelings(jana, vehicleId);

        await updateRefueling(jana, second, refueling({ dateTime: '2026-03-10T18:30:00', odometer: 50800 }), LATER);
        await updateRefueling(jana, second, refueling({ dateTime: '2026-03-10T18:30:00', odometer: 60000 }), LATER);

        expect((await listAll(jana, vehicleId)).items[0]).toMatchObject({ id: second, odometer: 60000 });
    });

    it('refuses an edit that raises a reading above the next record, and changes nothing', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const { first } = await twoRefuelings(jana, vehicleId);

        await expect(updateRefueling(jana, first, refueling({ odometer: 50801, amount: '1' }), LATER)).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_HIGH,
            conflict: { dateTime: '2026-03-10T18:30:00', odometer: 50800 }
        });
        expect((await listAll(jana, vehicleId)).items[1]).toMatchObject({ id: first, odometer: 50120, amount: '40.500' });
    });

    it('checks an edit that moves a Refueling to another date and time against its new neighbours', async () => {
        const jana = await createTestUser('jana', NOW);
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
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);
        const changed = refueling({
            fuel: Fuel.LPG,
            amount: '30.125',
            totalCost: '25',
            odometer: 50200,
            dateTime: '2026-03-02T07:00:00',
            fullTank: false,
            missed: true,
            location: { latitude: 48.716386, longitude: 21.261075 }
        });

        await updateRefueling(jana, id, changed, LATER);

        const { location, ...values } = changed;
        expect((await listAll(jana, vehicleId)).items).toEqual([
            { ...values, ...location, id, amount: '30.125', totalCost: '25.00', unitPrice: '0.830' }
        ]);
        expect(await db.refueling.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(LATER)
        });
    });

    it('deletes a Refueling, and refuses to delete it again', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);

        await deleteRefueling(jana, id);

        expect((await listAll(jana, vehicleId)).total).toBe(0);
        await expect(deleteRefueling(jana, id)).rejects.toMatchObject({ code: RefuelingsErrorCode.REFUELING_NOT_FOUND });
    });

    it('refuses to edit a Refueling that was deleted', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);
        await deleteRefueling(jana, id);

        await expect(updateRefueling(jana, id, refueling(), LATER)).rejects.toMatchObject({
            code: RefuelingsErrorCode.REFUELING_NOT_FOUND
        });
    });
});

describe.each([
    ['the first one starts first', false],
    ['the other one starts first', true]
])('two changes at the same moment, when %s', (_, lastFirst) => {
    it('keeps the Odometer readings in order when two Refuelings are edited', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const earlier = await createRefueling(jana, vehicleId, refueling({ odometer: 50120 }), NOW);
        const later = await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-10T18:30:00', odometer: 50800 }), NOW);

        const outcomes = await raceForVehicle(
            vehicleId,
            [
                () => updateRefueling(jana, earlier.id, refueling({ odometer: 50700 }), LATER),
                () => updateRefueling(jana, later.id, refueling({ dateTime: '2026-03-10T18:30:00', odometer: 50500 }), LATER)
            ],
            { lastFirst }
        );

        expectOneSucceeded(outcomes, [RefuelingsErrorCode.ODOMETER_TOO_HIGH, RefuelingsErrorCode.ODOMETER_TOO_LOW]);
        // Newest first.
        const readings = (await listAll(jana, vehicleId)).items.map(({ odometer }) => odometer);
        expect(readings).toEqual(outcomes[0].status === 'fulfilled' ? [50800, 50700] : [50500, 50120]);
    });

    it('refuses one of two Refuelings of one Fuel moved to the same date and time', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const first = await createRefueling(jana, vehicleId, refueling(), NOW);
        const second = await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-02T09:00:00' }), NOW);
        const moved = refueling({ dateTime: '2026-03-05T12:00:00' });

        const outcomes = await raceForVehicle(
            vehicleId,
            [() => updateRefueling(jana, first.id, moved, LATER), () => updateRefueling(jana, second.id, moved, LATER)],
            { lastFirst }
        );

        expectOneSucceeded(outcomes, RefuelingsErrorCode.DUPLICATE);
        const stored = (await listAll(jana, vehicleId)).items.map(({ dateTime }) => dateTime);
        expect(stored).toEqual(['2026-03-05T12:00:00', outcomes[0].status === 'fulfilled' ? '2026-03-02T09:00:00' : '2026-03-01T14:05:00']);
    });

    it('never leaves a Refueling with a Fuel that is removed from its Vehicle', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana, [Fuel.PETROL, Fuel.LPG]);
        const { id } = await createRefueling(jana, vehicleId, refueling({ fuel: Fuel.PETROL }), NOW);

        const outcomes = await raceForVehicle(
            vehicleId,
            [
                () => updateVehicle(jana, vehicleId, octavia([Fuel.PETROL]), LATER),
                () => updateRefueling(jana, id, refueling({ fuel: Fuel.LPG }), LATER)
            ],
            { lastFirst }
        );

        expectOneSucceeded(outcomes, [VehiclesErrorCode.FUEL_IN_USE, RefuelingsErrorCode.FUEL_NOT_ON_VEHICLE]);
        const removed = outcomes[0].status === 'fulfilled';
        expect((await getVehicle(jana, vehicleId)).fuels).toEqual(removed ? [Fuel.PETROL] : [Fuel.PETROL, Fuel.LPG]);
        expect((await listAll(jana, vehicleId)).items).toEqual([expect.objectContaining({ id, fuel: removed ? Fuel.PETROL : Fuel.LPG })]);
    });

    it('deletes a Refueling that is being edited', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);

        const [edited, deleted] = await raceForVehicle(
            vehicleId,
            [() => updateRefueling(jana, id, refueling({ amount: '30' }), LATER), () => deleteRefueling(jana, id)],
            { lastFirst }
        );

        expectSucceededOrRefused(edited, RefuelingsErrorCode.REFUELING_NOT_FOUND);
        expect(deleted).toMatchObject({ status: 'fulfilled' });
        expect((await listAll(jana, vehicleId)).total).toBe(0);
    });

    it('deletes a Vehicle whose Refueling is being edited', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);

        const [edited, deleted] = await raceForVehicle(
            vehicleId,
            [() => updateRefueling(jana, id, refueling({ amount: '30' }), LATER), () => deleteVehicle(jana, vehicleId)],
            { lastFirst }
        );

        expectSucceededOrRefused(edited, RefuelingsErrorCode.REFUELING_NOT_FOUND);
        expect(deleted).toMatchObject({ status: 'fulfilled' });
        expect(await db.refueling.count()).toBe(0);
    });
});

describe('Location', () => {
    const BRATISLAVA = { latitude: 48.148598, longitude: 17.107748 };
    const KOSICE = { latitude: 48.716386, longitude: 21.261075 };

    /** The Location of each listed Refueling, newest first. */
    async function listedLocations(owner: SessionUser, vehicleId: string) {
        return (await listAll(owner, vehicleId)).items.map(({ latitude, longitude }) => ({ latitude, longitude }));
    }

    it('stores a Location, rounded to 6 decimals, and a Refueling without one', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);

        await createRefueling(jana, vehicleId, refueling({ location: { latitude: 48.1485984999, longitude: -17.1077485001 } }), NOW);
        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-02T08:00:00', odometer: 50500 }), NOW);

        expect(await listedLocations(jana, vehicleId)).toEqual([
            { latitude: undefined, longitude: undefined },
            { latitude: 48.148598, longitude: -17.107749 }
        ]);
    });

    it('replaces a Location on edit, keeps it when the edit sends it back, and removes it when the edit sends none', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling({ location: BRATISLAVA }), NOW);

        await updateRefueling(jana, id, refueling({ amount: '41', location: BRATISLAVA }), LATER);
        expect(await listedLocations(jana, vehicleId)).toEqual([BRATISLAVA]);

        await updateRefueling(jana, id, refueling({ location: KOSICE }), LATER);
        expect(await listedLocations(jana, vehicleId)).toEqual([KOSICE]);

        await updateRefueling(jana, id, refueling({ location: null }), LATER);
        expect(await listedLocations(jana, vehicleId)).toEqual([{ latitude: undefined, longitude: undefined }]);
    });

    it("gives the Location of the Vehicle's latest Refueling that has one", async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        expect(await latestLocation(jana, vehicleId)).toBeNull();

        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-03-01T08:00:00', odometer: 50000, location: KOSICE }), NOW);
        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-02-01T08:00:00', odometer: 49000, location: BRATISLAVA }), NOW);
        await createRefueling(jana, vehicleId, refueling({ dateTime: '2026-04-01T08:00:00', odometer: 51000, location: null }), NOW);

        expect(await latestLocation(jana, vehicleId)).toEqual(KOSICE);
    });

    it("treats another User's Vehicle as if it did not exist", async () => {
        const jana = await createTestUser('jana', NOW);
        const peter = await createTestUser('peter', NOW);
        const vehicleId = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refueling({ location: BRATISLAVA }), NOW);

        await expect(latestLocation(peter, vehicleId)).rejects.toMatchObject({ code: RefuelingsErrorCode.VEHICLE_NOT_FOUND });
        await expect(latestLocation(jana, MISSING_ID)).rejects.toMatchObject({ code: RefuelingsErrorCode.VEHICLE_NOT_FOUND });
    });

    it('cannot store only one half of a Location, nor one off the map', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);

        await expect(db.refueling.update({ where: { id }, data: { latitude: 48 } })).rejects.toThrow(/Refueling_location_check/);
        await expect(db.refueling.update({ where: { id }, data: { latitude: 91, longitude: 17 } })).rejects.toThrow(
            /Refueling_location_check|out of range|overflow/
        );
        await expect(db.refueling.update({ where: { id }, data: { latitude: 48, longitude: 180.5 } })).rejects.toThrow(
            /Refueling_location_check/
        );
    });
});

describe('ownership', () => {
    it("treats another User's Vehicle as if it did not exist", async () => {
        const jana = await createTestUser('jana', NOW);
        const peter = await createTestUser('peter', NOW);
        const vehicleId = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refueling(), NOW);

        await expect(listAll(peter, vehicleId)).rejects.toMatchObject({ code: RefuelingsErrorCode.VEHICLE_NOT_FOUND });
        await expect(createRefueling(peter, vehicleId, refueling({ dateTime: '2026-04-01T08:00:00' }), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.VEHICLE_NOT_FOUND
        });
        expect((await listAll(jana, vehicleId)).total).toBe(1);
    });

    it("treats another User's Refueling as if it did not exist, and leaves it unchanged", async () => {
        const jana = await createTestUser('jana', NOW);
        const peter = await createTestUser('peter', NOW);
        const vehicleId = await createOctavia(jana);
        const { id } = await createRefueling(jana, vehicleId, refueling(), NOW);

        await expect(updateRefueling(peter, id, refueling({ amount: '1' }), LATER)).rejects.toMatchObject({
            code: RefuelingsErrorCode.REFUELING_NOT_FOUND
        });
        await expect(deleteRefueling(peter, id)).rejects.toMatchObject({ code: RefuelingsErrorCode.REFUELING_NOT_FOUND });
        expect((await listAll(jana, vehicleId)).items).toEqual([expect.objectContaining({ id, amount: '40.500' })]);
    });

    it('refuses a Vehicle or Refueling that does not exist', async () => {
        const jana = await createTestUser('jana', NOW);

        await expect(listAll(jana, MISSING_ID)).rejects.toMatchObject({ code: RefuelingsErrorCode.VEHICLE_NOT_FOUND });
        await expect(createRefueling(jana, MISSING_ID, refueling(), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.VEHICLE_NOT_FOUND
        });
        await expect(updateRefueling(jana, MISSING_ID, refueling(), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.REFUELING_NOT_FOUND
        });
    });
});
