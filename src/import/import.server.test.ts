import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Fuel, Role, UserState } from '../generated/prisma/client';
import { listExpenses } from '../expenses/expenses.server';
import { listRefuelings } from '../refuelings/refuelings.server';
import { createVehicle, getVehicle, listVehicles } from '../vehicles/vehicles.server';
import { ImportErrorCode, type ImportError } from './import.errors';
import { importRefuelingLog } from './import.server';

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

function vehicle(change: Record<string, unknown> = {}) {
    return {
        manufacturer: 'Škoda',
        model: 'Octavia',
        firstRegistration: '2019-03-05',
        licensePlate: 'BA123XY',
        vin: 'TMBJJ7NE0K0123456',
        colour: 'Modrá',
        fuels: ['PETROL', 'LPG'],
        refuelings: [
            {
                fuel: 'PETROL',
                amount: '40.5',
                totalCost: '65.20',
                odometer: 50120,
                dateTime: '2026-03-01T14:05:00',
                fullTank: true,
                missed: false
            },
            { fuel: 'LPG', amount: '30', totalCost: '24', odometer: 50120, dateTime: '2026-03-01T14:05:00', fullTank: false, missed: true }
        ],
        expenses: [
            { expenseType: 'STK', price: '45.5', odometer: 50200, dateTime: '2026-03-02T09:00:00', description: 'Emisná kontrola' },
            { expenseType: 'stk', price: '0', odometer: null, dateTime: '2026-04-02T09:00:00', description: null },
            { expenseType: 'Pneumatiky', price: '320', odometer: 50300, dateTime: '2026-04-03T09:00:00', description: null }
        ],
        ...change
    };
}

function file(...vehicles: unknown[]): string {
    return JSON.stringify({ format: 'refueling-log', version: 1, vehicles });
}

async function refusal(promise: Promise<unknown>): Promise<ImportError> {
    return promise.then(
        () => {
            throw new Error('Expected the Import to be refused');
        },
        (error: ImportError) => error
    );
}

describe('importRefuelingLog', () => {
    it('adds each Vehicle of the file with its Fuels, Refuelings and Expenses', async () => {
        const jana = await createUser('jana');

        expect(await importRefuelingLog(jana, file(vehicle()), NOW)).toEqual({ vehicles: 1, refuelings: 2, expenses: 3 });

        const [{ id: vehicleId }] = await listVehicles(jana);
        expect(await getVehicle(jana, vehicleId)).toEqual({
            id: vehicleId,
            manufacturer: 'Škoda',
            model: 'Octavia',
            firstRegistration: '2019-03-05',
            licensePlate: 'BA123XY',
            vin: 'TMBJJ7NE0K0123456',
            colour: 'Modrá',
            fuels: [Fuel.PETROL, Fuel.LPG],
            pictureId: null
        });
        const refuelings = await listRefuelings(jana, { vehicleId, page: 0, pageSize: 100, fuel: null });
        expect(
            refuelings.items.map(({ fuel, amount, totalCost, unitPrice, odometer, dateTime, fullTank, missed }) => ({
                fuel,
                amount,
                totalCost,
                unitPrice,
                odometer,
                dateTime,
                fullTank,
                missed
            }))
        ).toEqual([
            {
                fuel: Fuel.LPG,
                amount: '30.000',
                totalCost: '24.00',
                unitPrice: '0.800',
                odometer: 50120,
                dateTime: '2026-03-01T14:05:00',
                fullTank: false,
                missed: true
            },
            {
                fuel: Fuel.PETROL,
                amount: '40.500',
                totalCost: '65.20',
                unitPrice: '1.610',
                odometer: 50120,
                dateTime: '2026-03-01T14:05:00',
                fullTank: true,
                missed: false
            }
        ]);
        const expenses = await listExpenses(jana, { vehicleId, page: 0, pageSize: 100, categoryId: null });
        expect(
            expenses.items.map(({ categoryName, price, description, odometer, dateTime }) => ({
                categoryName,
                price,
                description,
                odometer,
                dateTime
            }))
        ).toEqual([
            { categoryName: 'Pneumatiky', price: '320.00', description: undefined, odometer: 50300, dateTime: '2026-04-03T09:00:00' },
            { categoryName: 'STK', price: '0.00', description: undefined, odometer: undefined, dateTime: '2026-04-02T09:00:00' },
            { categoryName: 'STK', price: '45.50', description: 'Emisná kontrola', odometer: 50200, dateTime: '2026-03-02T09:00:00' }
        ]);
    });

    it('creates Categories only on the Vehicles whose Expenses use them, one per name whatever the case, without Service intervals', async () => {
        const jana = await createUser('jana');
        const felicia = vehicle({
            manufacturer: 'Škoda',
            model: 'Felicia',
            fuels: ['DIESEL'],
            refuelings: [],
            expenses: [{ expenseType: 'Servis', price: '100', odometer: null, dateTime: '2026-01-01T08:00:00', description: null }]
        });

        await importRefuelingLog(jana, file(vehicle(), felicia, vehicle({ model: 'Fabia', expenses: [] })), NOW);

        const categories = await db.category.findMany({
            select: { name: true, serviceIntervalKm: true, serviceIntervalMonths: true, vehicle: { select: { model: true } } },
            orderBy: [{ vehicle: { model: 'asc' } }, { name: 'asc' }]
        });
        expect(categories).toEqual([
            { name: 'Servis', serviceIntervalKm: null, serviceIntervalMonths: null, vehicle: { model: 'Felicia' } },
            { name: 'Pneumatiky', serviceIntervalKm: null, serviceIntervalMonths: null, vehicle: { model: 'Octavia' } },
            { name: 'STK', serviceIntervalKm: null, serviceIntervalMonths: null, vehicle: { model: 'Octavia' } }
        ]);
    });

    it('adds new Vehicles and never merges them into the User’s existing ones', async () => {
        const jana = await createUser('jana');
        const existing = await createVehicle(
            jana,
            {
                manufacturer: 'Škoda',
                model: 'Octavia',
                fuels: [Fuel.PETROL],
                firstRegistration: null,
                licensePlate: 'BA123XY',
                vin: 'TMBJJ7NE0K0123456',
                colour: null
            },
            NOW
        );

        await importRefuelingLog(jana, file(vehicle()), NOW);

        expect((await listVehicles(jana)).map(({ id }) => id)).toHaveLength(2);
        expect(await db.refueling.count({ where: { vehicleId: existing.id } })).toBe(0);
        expect(await db.vehicleFuel.count({ where: { vehicleId: existing.id } })).toBe(1);
    });

    it('imports nothing when any Vehicle breaks a rule, and lists every problem', async () => {
        const jana = await createUser('jana');
        const broken = vehicle({ model: 'Fabia', fuels: ['DIESEL'] });

        const error = await refusal(importRefuelingLog(jana, file(vehicle(), broken), NOW));

        expect(error.code).toBe(ImportErrorCode.INVALID_FILE);
        expect(error.issues.map(({ vehicle: at, record, field }) => ({ vehicle: at, record, field }))).toEqual([
            { vehicle: 1, record: { kind: 'REFUELING', index: 0 }, field: 'fuel' },
            { vehicle: 1, record: { kind: 'REFUELING', index: 1 }, field: 'fuel' }
        ]);
        expect(await db.vehicle.count()).toBe(0);
        expect(await db.category.count()).toBe(0);
        expect(await db.refueling.count()).toBe(0);
        expect(await db.expense.count()).toBe(0);
    });

    it('imports nothing when writing fails part way', async () => {
        const jana = await createUser('jana');
        const fabia = vehicle({
            model: 'Fabia',
            expenses: [{ expenseType: 'STK', price: '1', odometer: null, dateTime: '2026-01-01T08:00:00', description: 'fails' }]
        });
        // The database refuses the second Vehicle's Expense, after the first Vehicle has been written.
        await db.$executeRaw`ALTER TABLE "Expense" ADD CONSTRAINT import_test_fails CHECK (description IS DISTINCT FROM 'fails')`;
        try {
            await expect(importRefuelingLog(jana, file(vehicle(), fabia), NOW)).rejects.toThrow(/import_test_fails/);
        } finally {
            await db.$executeRaw`ALTER TABLE "Expense" DROP CONSTRAINT import_test_fails`;
        }

        expect(await db.vehicle.count()).toBe(0);
        expect(await db.category.count()).toBe(0);
        expect(await db.refueling.count()).toBe(0);
        expect(await db.expense.count()).toBe(0);
    });
});
