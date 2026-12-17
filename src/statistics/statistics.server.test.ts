import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth/auth.types';
import { createCategory } from '../categories/categories.server';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { createExpense } from '../expenses/expenses.server';
import { Fuel, Role, UserState } from '../generated/prisma/client';
import { createRefueling } from '../refuelings/refuelings.server';
import { VehiclesErrorCode } from '../vehicles/vehicles.errors';
import { createVehicle } from '../vehicles/vehicles.server';
import { RangePreset } from './statistics-range';
import { vehicleStatistics } from './statistics.server';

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

async function createCar(owner: SessionUser, fuels: Fuel[]): Promise<string> {
    const { id } = await createVehicle(
        owner,
        { manufacturer: 'Škoda', model: 'Octavia', fuels, firstRegistration: null, licensePlate: null, vin: null, colour: null },
        NOW
    );
    return id;
}

async function addRefueling(owner: SessionUser, vehicleId: string, dateTime: string, odometer: number, amount: string, totalCost: string) {
    await createRefueling(owner, vehicleId, { fuel: Fuel.LPG, amount, totalCost, odometer, dateTime, fullTank: true, missed: false }, NOW);
}

describe('vehicleStatistics', () => {
    it("adds up a preset range of the Vehicle's records, ending on the day of now", async () => {
        const jana = await createUser('jana');
        const octavia = await createCar(jana, [Fuel.PETROL, Fuel.LPG]);
        // The last 30 days are 13.11.2026 to 12.12.2026; the first Refueling only starts the km and the stretch.
        await addRefueling(jana, octavia, '2026-11-12T23:59:59', 10_000, '30', '25.00');
        await addRefueling(jana, octavia, '2026-11-20T08:00:00', 10_400, '32', '27.20');
        await addRefueling(jana, octavia, '2026-12-05T08:00:00', 10_800, '34', '28.90');
        const { id: service } = await createCategory(
            jana,
            octavia,
            { name: 'Servis', serviceIntervalKm: null, serviceIntervalMonths: null },
            NOW
        );
        await createExpense(
            jana,
            octavia,
            { categoryId: service, price: '150.5', description: null, odometer: null, dateTime: '2026-12-01T08:00:00' },
            NOW
        );
        await createExpense(
            jana,
            octavia,
            { categoryId: service, price: '99', description: null, odometer: null, dateTime: '2026-11-01T08:00:00' },
            NOW
        );

        const statistics = await vehicleStatistics(jana, octavia, RangePreset.LAST_30_DAYS, NOW);

        expect(statistics).toMatchObject({
            from: '2026-11-13',
            to: '2026-12-12',
            fuels: [Fuel.PETROL, Fuel.LPG],
            estimate: true,
            empty: false,
            // 56.10 EUR for 800 km.
            totals: { refuelings: '56.10', expenses: '150.50', total: '206.60', costPer100Km: '7.01' },
            expensesByCategory: [{ categoryId: service, name: 'Servis', cost: '150.50' }]
        });
        expect(statistics.months.map(({ month, consumption, unitPrice }) => ({ month, consumption, unitPrice }))).toEqual([
            { month: '2026-11', consumption: { [Fuel.LPG]: '8.00' }, unitPrice: { [Fuel.LPG]: '0.850' } },
            { month: '2026-12', consumption: { [Fuel.LPG]: '8.50' }, unitPrice: { [Fuel.LPG]: '0.850' } }
        ]);
    });

    it('takes a custom range as it is', async () => {
        const jana = await createUser('jana');
        const octavia = await createCar(jana, [Fuel.LPG]);
        await addRefueling(jana, octavia, '2026-01-10T08:00:00', 10_000, '30', '25.00');

        const statistics = await vehicleStatistics(jana, octavia, { from: '2025-12-01', to: '2026-01-31' }, NOW);

        expect(statistics).toMatchObject({ from: '2025-12-01', to: '2026-01-31', estimate: false, totals: { refuelings: '25.00' } });
        expect(statistics.months.map(({ month }) => month)).toEqual(['2025-12', '2026-01']);
    });

    it('measures each Fuel on its own, from a Refueling before the range, and the Cost per 100 km over all Fuels', async () => {
        const jana = await createUser('jana');
        const octavia = await createCar(jana, [Fuel.PETROL, Fuel.LPG]);
        for (const refueling of [
            { dateTime: '2026-02-25T08:00:00', odometer: 10_000, fuel: Fuel.PETROL, amount: '40.5', totalCost: '50' },
            { dateTime: '2026-03-02T08:00:00', odometer: 10_100, fuel: Fuel.LPG, amount: '40.5', totalCost: '20' },
            { dateTime: '2026-03-10T08:00:00', odometer: 10_600, fuel: Fuel.PETROL, amount: '30', totalCost: '45.50' },
            { dateTime: '2026-03-20T08:00:00', odometer: 11_000, fuel: Fuel.LPG, amount: '36', totalCost: '30' },
            { dateTime: '2026-04-05T08:00:00', odometer: 11_500, fuel: Fuel.PETROL, amount: '30', totalCost: '48' }
        ]) {
            await createRefueling(jana, octavia, { ...refueling, fullTank: true, missed: false }, NOW);
        }

        const statistics = await vehicleStatistics(jana, octavia, { from: '2026-03-01', to: '2026-03-31' }, NOW);

        expect(statistics.estimate).toBe(true);
        // (20 + 45.50 + 30) / (11 000 − 10 000) × 100
        expect(statistics.totals.costPer100Km).toBe('9.55');
        // Petrol's stretch from 25 February ends inside March (30 l over 600 km), and LPG's 36 l over 900 km too.
        expect(statistics.months.map(({ month, consumption }) => ({ month, consumption }))).toEqual([
            { month: '2026-03', consumption: { [Fuel.PETROL]: '5.00', [Fuel.LPG]: '4.00' } }
        ]);
    });

    it('has no figures for a Vehicle without records', async () => {
        const jana = await createUser('jana');
        const octavia = await createCar(jana, [Fuel.DIESEL]);

        expect(await vehicleStatistics(jana, octavia, RangePreset.ALL_TIME, NOW)).toEqual({
            from: null,
            to: null,
            fuels: [Fuel.DIESEL],
            estimate: false,
            empty: true,
            totals: { refuelings: '0.00', expenses: '0.00', total: '0.00', costPer100Km: null },
            months: [],
            expensesByCategory: []
        });
    });

    it("refuses another User's Vehicle, also for an Admin, as one that does not exist", async () => {
        const jana = await createUser('jana');
        const admin = await createUser('admin', Role.ADMIN);
        const octavia = await createCar(jana, [Fuel.LPG]);

        for (const actor of [admin, await createUser('peter')]) {
            await expect(vehicleStatistics(actor, octavia, RangePreset.ALL_TIME, NOW)).rejects.toMatchObject({
                code: VehiclesErrorCode.VEHICLE_NOT_FOUND
            });
        }
        await expect(vehicleStatistics(jana, '0193a5e2-7c1d-7000-8000-000000000000', RangePreset.ALL_TIME, NOW)).rejects.toMatchObject({
            code: VehiclesErrorCode.VEHICLE_NOT_FOUND
        });
    });
});
