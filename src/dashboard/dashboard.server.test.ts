import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth/auth.types';
import { createCategory } from '../categories/categories.server';
import { ServiceStatus } from '../categories/service-status';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { createExpense } from '../expenses/expenses.server';
import { Fuel, Role, UserState } from '../generated/prisma/client';
import { createRefueling } from '../refuelings/refuelings.server';
import { createVehicle } from '../vehicles/vehicles.server';
import { dashboard } from './dashboard.server';

const NOW = '2026-12-12T10:00:00';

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

async function createCar(owner: SessionUser, manufacturer: string, model: string): Promise<string> {
    const { id } = await createVehicle(
        owner,
        { manufacturer, model, fuels: [Fuel.PETROL], firstRegistration: null, licensePlate: null, vin: null, colour: null },
        NOW
    );
    return id;
}

async function addCategory(owner: SessionUser, vehicleId: string, name: string, km: number | null, months: number | null) {
    const { id } = await createCategory(owner, vehicleId, { name, serviceIntervalKm: km, serviceIntervalMonths: months }, NOW);
    return id;
}

async function addExpense(owner: SessionUser, vehicleId: string, categoryId: string, dateTime: string, odometer: number | null) {
    await createExpense(owner, vehicleId, { categoryId, price: '100', description: null, odometer, dateTime }, NOW);
}

async function addRefueling(owner: SessionUser, vehicleId: string, dateTime: string, odometer: number, totalCost: string) {
    await createRefueling(
        owner,
        vehicleId,
        { fuel: Fuel.PETROL, amount: '40', totalCost, odometer, dateTime, fullTank: true, missed: false },
        NOW
    );
}

describe('dashboard', () => {
    it('lists every Category needing attention across the Vehicles, Overdue first, then Due soon, then Never recorded', async () => {
        const jana = await createUser('jana');
        const octavia = await createCar(jana, 'Škoda', 'Octavia');
        const fabia = await createCar(jana, 'Škoda', 'Fabia');
        // Octavia: STK is Due soon (due 1.1.2027), Oil is Overdue by distance, Tyres were never recorded, Wash has no interval.
        const stk = await addCategory(jana, octavia, 'STK', null, 24);
        const oil = await addCategory(jana, octavia, 'Olej', 15000, null);
        const tyres = await addCategory(jana, octavia, 'Pneumatiky', null, 12);
        await addCategory(jana, octavia, 'Umývanie', null, null);
        await addExpense(jana, octavia, stk, '2025-01-01T09:00:00', null);
        await addExpense(jana, octavia, oil, '2025-06-01T09:00:00', 40000);
        await addRefueling(jana, octavia, '2026-11-01T09:00:00', 55000, '60');
        // Fabia: Insurance is Overdue by time, Service is OK.
        const insurance = await addCategory(jana, fabia, 'Poistenie', null, 12);
        const service = await addCategory(jana, fabia, 'Servis', null, 12);
        await addExpense(jana, fabia, insurance, '2025-11-01T09:00:00', null);
        await addExpense(jana, fabia, service, '2026-10-01T09:00:00', null);

        const { attention } = await dashboard(jana, NOW);

        // Vehicles in the order they are listed (Fabia before Octavia), Categories by name within each.
        expect(attention).toEqual([
            {
                vehicleId: fabia,
                categoryId: insurance,
                categoryName: 'Poistenie',
                status: ServiceStatus.OVERDUE,
                remaining: { km: null, days: -41 }
            },
            { vehicleId: octavia, categoryId: oil, categoryName: 'Olej', status: ServiceStatus.OVERDUE, remaining: { km: 0, days: null } },
            { vehicleId: octavia, categoryId: stk, categoryName: 'STK', status: ServiceStatus.DUE_SOON, remaining: { km: null, days: 20 } },
            {
                vehicleId: octavia,
                categoryId: tyres,
                categoryName: 'Pneumatiky',
                status: ServiceStatus.NEVER_RECORDED,
                remaining: { km: null, days: null }
            }
        ]);
    });

    it('sums up each Vehicle: its latest Odometer reading, its Cost per 100 km over the last 12 months and how many Categories need attention', async () => {
        const jana = await createUser('jana');
        const octavia = await createCar(jana, 'Škoda', 'Octavia');
        const fabia = await createCar(jana, 'Škoda', 'Fabia');
        // Octavia: the last Refueling before the 12 months (13.12.2025 to 12.12.2026) starts the km at 50 000; then come
        // 1 000 km for 160 EUR.
        await addRefueling(jana, octavia, '2025-12-12T23:59:59', 50000, '500');
        await addRefueling(jana, octavia, '2025-12-13T00:00:00', 50200, '30');
        await addRefueling(jana, octavia, '2026-06-01T09:00:00', 50600, '50');
        await addRefueling(jana, octavia, '2026-11-01T09:00:00', 51000, '80');
        // An Expense has the highest reading, which counts as the latest Odometer reading but not towards the km.
        const service = await addCategory(jana, octavia, 'Servis', 5000, null);
        await addExpense(jana, octavia, service, '2026-12-01T09:00:00', 51200);
        await addCategory(jana, octavia, 'STK', null, 24);

        const { vehicles } = await dashboard(jana, NOW);

        expect(vehicles).toEqual([
            {
                id: fabia,
                manufacturer: 'Škoda',
                model: 'Fabia',
                pictureId: null,
                latestOdometer: null,
                costPer100Km: null,
                attentionCount: 0
            },
            {
                id: octavia,
                manufacturer: 'Škoda',
                model: 'Octavia',
                pictureId: null,
                latestOdometer: 51200,
                costPer100Km: '16.00',
                attentionCount: 1
            }
        ]);
    });

    it('takes the highest Odometer reading of any kind as the latest, also when only Expenses or a Refueling has it', async () => {
        const jana = await createUser('jana');
        const octavia = await createCar(jana, 'Škoda', 'Octavia');
        const fabia = await createCar(jana, 'Škoda', 'Fabia');
        // Fabia has readings on Expenses only; the latest Expense has none.
        const fabiaService = await addCategory(jana, fabia, 'Servis', null, null);
        await addExpense(jana, fabia, fabiaService, '2026-10-01T09:00:00', 30100);
        await addExpense(jana, fabia, fabiaService, '2026-11-01T09:00:00', null);
        // Octavia's highest reading is a Refueling's, entered before an earlier Expense with a lower one.
        const octaviaService = await addCategory(jana, octavia, 'Servis', null, null);
        await addRefueling(jana, octavia, '2026-11-01T09:00:00', 51000, '80');
        await addExpense(jana, octavia, octaviaService, '2026-10-01T09:00:00', 50400);

        const { vehicles } = await dashboard(jana, NOW);

        expect(vehicles.map(({ id, latestOdometer }) => ({ id, latestOdometer }))).toEqual([
            { id: fabia, latestOdometer: 30100 },
            { id: octavia, latestOdometer: 51000 }
        ]);
    });

    it("shows only the User's own Vehicles and Categories, and nothing to a User without Vehicles", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const admin = await createUser('admin');
        await db.user.update({ where: { id: admin.id }, data: { role: Role.ADMIN } });
        const octavia = await createCar(jana, 'Škoda', 'Octavia');
        await addCategory(jana, octavia, 'STK', null, 24);
        await addRefueling(jana, octavia, '2026-11-01T09:00:00', 51000, '80');
        const golf = await createCar(peter, 'Volkswagen', 'Golf');
        const oil = await addCategory(peter, golf, 'Olej', 15000, 12);

        expect(await dashboard(peter, NOW)).toEqual({
            attention: [
                {
                    vehicleId: golf,
                    categoryId: oil,
                    categoryName: 'Olej',
                    status: ServiceStatus.NEVER_RECORDED,
                    remaining: { km: null, days: null }
                }
            ],
            vehicles: [
                {
                    id: golf,
                    manufacturer: 'Volkswagen',
                    model: 'Golf',
                    pictureId: null,
                    latestOdometer: null,
                    costPer100Km: null,
                    attentionCount: 1
                }
            ]
        });
        expect(await dashboard({ ...admin, role: Role.ADMIN }, NOW)).toEqual({ attention: [], vehicles: [] });
    });
});
