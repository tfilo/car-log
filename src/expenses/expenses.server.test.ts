import { describe, expect, it } from 'vitest';
import { expectOneSucceeded, expectSucceededOrRefused, raceForVehicle } from '../../test/race';
import type { SessionUser } from '../auth/auth.types';
import { CategoriesErrorCode } from '../categories/categories.errors';
import { createCategory, deleteCategory, listCategories } from '../categories/categories.server';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Fuel, Role, UserState } from '../generated/prisma/client';
import { OdometerRecordKind } from '../odometer/odometer-record';
import { RefuelingsErrorCode } from '../refuelings/refuelings.errors';
import { createRefueling, listRefuelings, updateRefueling } from '../refuelings/refuelings.server';
import { vehicleStatistics } from '../statistics/statistics.server';
import { createVehicle } from '../vehicles/vehicles.server';
import { ExpensesErrorCode } from './expenses.errors';
import type { ExpenseInput } from './expenses.schema';
import { createExpense, deleteExpense, listExpenses, updateExpense } from './expenses.server';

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

/** A Škoda Octavia with the Categories STK and Servis. */
async function createOctavia(owner: SessionUser) {
    const { id: vehicleId } = await createVehicle(
        owner,
        {
            manufacturer: 'Škoda',
            model: 'Octavia',
            fuels: [Fuel.PETROL],
            firstRegistration: null,
            licensePlate: null,
            vin: null,
            colour: null
        },
        NOW
    );
    const noInterval = { serviceIntervalKm: null, serviceIntervalMonths: null };
    const stk = await createCategory(owner, vehicleId, { name: 'STK', ...noInterval }, NOW);
    const service = await createCategory(owner, vehicleId, { name: 'Servis', ...noInterval }, NOW);
    return { vehicleId, stk: stk.id, service: service.id };
}

/** An Expense of 120 EUR in `categoryId` on 1 March 2026 at 14:05, with no description and no reading, with any of its values changed. */
function expense(categoryId: string, change: Partial<ExpenseInput> = {}): ExpenseInput {
    return { categoryId, price: '120', description: null, odometer: null, dateTime: '2026-03-01T14:05:00', ...change };
}

/** A petrol Refueling at a date and time and an Odometer reading. */
function refuelingAt(dateTime: string, odometer: number) {
    return { fuel: Fuel.PETROL, amount: '40', totalCost: '64', odometer, dateTime, fullTank: true, missed: false };
}

async function listAll(owner: SessionUser, vehicleId: string, categoryId: string | null = null) {
    return listExpenses(owner, { vehicleId, page: 0, pageSize: 100, categoryId });
}

describe('createExpense and listExpenses', () => {
    it('records an Expense with every field and lists it with its Category', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);

        const { id } = await createExpense(
            jana,
            vehicleId,
            expense(stk, { price: '45.5', description: 'Emisná kontrola', odometer: 50120 }),
            NOW
        );

        expect(await listAll(jana, vehicleId)).toEqual({
            total: 1,
            items: [
                {
                    id,
                    categoryId: stk,
                    categoryName: 'STK',
                    price: '45.50',
                    description: 'Emisná kontrola',
                    odometer: 50120,
                    dateTime: '2026-03-01T14:05:00'
                }
            ]
        });
    });

    it('records an Expense with a price of 0 and without a description or reading', async () => {
        const jana = await createUser('jana');
        const { vehicleId, service } = await createOctavia(jana);

        const { id } = await createExpense(jana, vehicleId, expense(service, { price: '0' }), NOW);

        expect((await listAll(jana, vehicleId)).items).toEqual([
            {
                id,
                categoryId: service,
                categoryName: 'Servis',
                price: '0.00',
                description: undefined,
                odometer: undefined,
                dateTime: '2026-03-01T14:05:00'
            }
        ]);
        expect(await db.expense.findUnique({ where: { id }, select: { description: true, odometer: true } })).toEqual({
            description: null,
            odometer: null
        });
    });

    it('stores the creation time from `now`', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);

        const { id } = await createExpense(jana, vehicleId, expense(stk), NOW);

        expect(await db.expense.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        });
    });

    it('lists newest first, one page at a time, with the total over all pages', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        for (const day of ['03', '01', '04', '02', '05']) {
            await createExpense(jana, vehicleId, expense(stk, { dateTime: `2026-03-${day}T08:00:00`, price: day }), NOW);
        }

        const first = await listExpenses(jana, { vehicleId, page: 0, pageSize: 2, categoryId: null });
        const last = await listExpenses(jana, { vehicleId, page: 2, pageSize: 2, categoryId: null });

        expect(first.total).toBe(5);
        expect(first.items.map(({ price }) => price)).toEqual(['5.00', '4.00']);
        expect(last.items.map(({ price }) => price)).toEqual(['1.00']);
    });

    it('lists only the Expenses of one Category when filtered', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk, service } = await createOctavia(jana);
        await createExpense(jana, vehicleId, expense(stk), NOW);
        await createExpense(jana, vehicleId, expense(service), NOW);
        await createExpense(jana, vehicleId, expense(service, { dateTime: '2026-04-01T08:00:00' }), NOW);

        const services = await listAll(jana, vehicleId, service);

        expect(services.total).toBe(2);
        expect(services.items.map(({ categoryName }) => categoryName)).toEqual(['Servis', 'Servis']);
    });

    it('refuses a Category of another Vehicle, or one that does not exist', async () => {
        const jana = await createUser('jana');
        const octavia = await createOctavia(jana);
        const fabia = await createOctavia(jana);

        await expect(createExpense(jana, octavia.vehicleId, expense(fabia.stk), NOW)).rejects.toMatchObject({
            code: ExpensesErrorCode.CATEGORY_NOT_FOUND
        });
        await expect(createExpense(jana, octavia.vehicleId, expense(MISSING_ID), NOW)).rejects.toMatchObject({
            code: ExpensesErrorCode.CATEGORY_NOT_FOUND
        });
        expect((await listAll(jana, octavia.vehicleId)).total).toBe(0);
    });
});

describe('the odometer history shared with Refuelings', () => {
    it('checks an Expense against Refuelings, and names the Refueling it conflicts with', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-01T14:05:00', 50120), NOW);
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-10T18:30:00', 50800), NOW);

        await expect(
            createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 50000 }), NOW)
        ).rejects.toMatchObject({
            code: ExpensesErrorCode.ODOMETER_TOO_LOW,
            conflict: { kind: OdometerRecordKind.REFUELING, dateTime: '2026-03-01T14:05:00', odometer: 50120 }
        });
        await expect(
            createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 50801 }), NOW)
        ).rejects.toMatchObject({
            code: ExpensesErrorCode.ODOMETER_TOO_HIGH,
            conflict: { kind: OdometerRecordKind.REFUELING, dateTime: '2026-03-10T18:30:00', odometer: 50800 }
        });
        await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 50500 }), NOW);
    });

    it('checks a Refueling against Expenses, and names the Expense it conflicts with', async () => {
        const jana = await createUser('jana');
        const { vehicleId, service } = await createOctavia(jana);
        await createExpense(jana, vehicleId, expense(service, { dateTime: '2026-03-05T12:00:00', odometer: 50500 }), NOW);

        await expect(createRefueling(jana, vehicleId, refuelingAt('2026-03-10T18:30:00', 50400), NOW)).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_LOW,
            conflict: { kind: OdometerRecordKind.EXPENSE, dateTime: '2026-03-05T12:00:00', odometer: 50500 }
        });
        const { id } = await createRefueling(jana, vehicleId, refuelingAt('2026-03-01T14:05:00', 50120), NOW);
        await expect(updateRefueling(jana, id, refuelingAt('2026-03-01T14:05:00', 50600), LATER)).rejects.toMatchObject({
            code: RefuelingsErrorCode.ODOMETER_TOO_HIGH,
            conflict: { kind: OdometerRecordKind.EXPENSE, dateTime: '2026-03-05T12:00:00', odometer: 50500 }
        });
    });

    it('checks Expenses against each other', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk, service } = await createOctavia(jana);
        await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 50500 }), NOW);

        await expect(
            createExpense(jana, vehicleId, expense(service, { dateTime: '2026-03-06T12:00:00', odometer: 50499 }), NOW)
        ).rejects.toMatchObject({
            code: ExpensesErrorCode.ODOMETER_TOO_LOW,
            conflict: { kind: OdometerRecordKind.EXPENSE, dateTime: '2026-03-05T12:00:00', odometer: 50500 }
        });
    });

    it('skips Expenses without a reading, in both directions', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-10T18:30:00', 50800), NOW);

        // Any date, before or after the Refueling, is fine without a reading.
        await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-20T08:00:00' }), NOW);
        await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-01T08:00:00' }), NOW);
        // And a Refueling is not checked against them.
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-25T08:00:00', 51000), NOW);

        expect((await listAll(jana, vehicleId)).total).toBe(2);
    });

    it('lets an edit keep its reading without conflicting with the Expense itself, and checks a moved one against its new neighbours', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-10T18:30:00', 50800), NOW);
        const { id } = await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 50500 }), NOW);

        await updateExpense(jana, id, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 50500, price: '99' }), LATER);
        await expect(
            updateExpense(jana, id, expense(stk, { dateTime: '2026-03-11T12:00:00', odometer: 50500 }), LATER)
        ).rejects.toMatchObject({
            code: ExpensesErrorCode.ODOMETER_TOO_LOW,
            conflict: { kind: OdometerRecordKind.REFUELING, dateTime: '2026-03-10T18:30:00', odometer: 50800 }
        });
        // Removing the reading takes the Expense out of the history, so it can move anywhere.
        await updateExpense(jana, id, expense(stk, { dateTime: '2026-03-11T12:00:00', odometer: null }), LATER);

        expect((await listAll(jana, vehicleId)).items).toEqual([
            expect.objectContaining({ id, dateTime: '2026-03-11T12:00:00', odometer: undefined, price: '120.00' })
        ]);
    });

    it('names the highest earlier or the lowest later of several conflicting records, and among equal readings the nearest', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-01T08:00:00', 50100), NOW);
        await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-02T08:00:00', odometer: 50200 }), NOW);
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-03T08:00:00', 50200), NOW);
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-10T08:00:00', 50800), NOW);
        await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-11T08:00:00', odometer: 50800 }), NOW);
        await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-12T08:00:00', odometer: 50900 }), NOW);

        await expect(
            createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 50000 }), NOW)
        ).rejects.toMatchObject({
            code: ExpensesErrorCode.ODOMETER_TOO_LOW,
            conflict: { kind: OdometerRecordKind.REFUELING, dateTime: '2026-03-03T08:00:00', odometer: 50200 }
        });
        await expect(
            createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 51000 }), NOW)
        ).rejects.toMatchObject({
            code: ExpensesErrorCode.ODOMETER_TOO_HIGH,
            conflict: { kind: OdometerRecordKind.REFUELING, dateTime: '2026-03-10T08:00:00', odometer: 50800 }
        });
    });

    it('refuses an edit to a reading that does not fit, and changes nothing', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-01T14:05:00', 50120), NOW);
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-10T18:30:00', 50800), NOW);
        const { id } = await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 50500 }), NOW);

        await expect(
            updateExpense(jana, id, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 50801, price: '99' }), LATER)
        ).rejects.toMatchObject({
            code: ExpensesErrorCode.ODOMETER_TOO_HIGH,
            conflict: { kind: OdometerRecordKind.REFUELING, dateTime: '2026-03-10T18:30:00', odometer: 50800 }
        });
        await expect(
            updateExpense(jana, id, expense(stk, { dateTime: '2026-03-05T12:00:00', odometer: 50100, price: '99' }), LATER)
        ).rejects.toMatchObject({
            code: ExpensesErrorCode.ODOMETER_TOO_LOW,
            conflict: { kind: OdometerRecordKind.REFUELING, dateTime: '2026-03-01T14:05:00', odometer: 50120 }
        });

        expect((await listAll(jana, vehicleId)).items).toEqual([
            expect.objectContaining({ id, dateTime: '2026-03-05T12:00:00', odometer: 50500, price: '120.00' })
        ]);
    });

    it('leaves Expense readings out of the km driven for the Cost per 100 km', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        await createRefueling(jana, vehicleId, refuelingAt('2026-02-20T08:00:00', 10_000), NOW);
        await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-02-28T08:00:00', odometer: 10_300 }), NOW);
        await createRefueling(jana, vehicleId, refuelingAt('2026-03-10T08:00:00', 10_400), NOW);
        await createExpense(jana, vehicleId, expense(stk, { dateTime: '2026-03-20T08:00:00', odometer: 10_800 }), NOW);

        // A Refueling pays for the km since the one before it, so the 64 EUR of March cover 10 000 to 10 400 km: the
        // Expense before March does not shorten them, nor does the one after the Refueling add km it has not paid for.
        const { totals } = await vehicleStatistics(jana, vehicleId, { from: '2026-03-01', to: '2026-03-31' }, NOW);
        expect(totals.costPer100Km).toBe('16.00');
    });
});

describe('updateExpense and deleteExpense', () => {
    it('replaces every value, its Category included, and keeps the creation time', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk, service } = await createOctavia(jana);
        const { id } = await createExpense(jana, vehicleId, expense(stk, { description: 'Emisná kontrola', odometer: 50120 }), NOW);

        await updateExpense(
            jana,
            id,
            expense(service, { price: '310.4', description: 'Výmena oleja', odometer: 50200, dateTime: '2026-03-02T07:00:00' }),
            LATER
        );

        expect((await listAll(jana, vehicleId)).items).toEqual([
            {
                id,
                categoryId: service,
                categoryName: 'Servis',
                price: '310.40',
                description: 'Výmena oleja',
                odometer: 50200,
                dateTime: '2026-03-02T07:00:00'
            }
        ]);
        expect(await db.expense.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(LATER)
        });
    });

    it("refuses to move an Expense to another Vehicle's Category, and changes nothing", async () => {
        const jana = await createUser('jana');
        const octavia = await createOctavia(jana);
        const fabia = await createOctavia(jana);
        const { id } = await createExpense(jana, octavia.vehicleId, expense(octavia.stk), NOW);

        await expect(updateExpense(jana, id, expense(fabia.stk, { price: '1' }), LATER)).rejects.toMatchObject({
            code: ExpensesErrorCode.CATEGORY_NOT_FOUND
        });
        expect((await listAll(jana, octavia.vehicleId)).items).toEqual([
            expect.objectContaining({ id, categoryId: octavia.stk, price: '120.00' })
        ]);
    });

    it('deletes an Expense, and refuses to delete or edit it again', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        const { id } = await createExpense(jana, vehicleId, expense(stk), NOW);

        await deleteExpense(jana, id);

        expect((await listAll(jana, vehicleId)).total).toBe(0);
        await expect(deleteExpense(jana, id)).rejects.toMatchObject({ code: ExpensesErrorCode.EXPENSE_NOT_FOUND });
        await expect(updateExpense(jana, id, expense(stk), LATER)).rejects.toMatchObject({ code: ExpensesErrorCode.EXPENSE_NOT_FOUND });
    });
});

describe.each([
    ['the first one starts first', false],
    ['the other one starts first', true]
])('two changes at the same moment, when %s', (_, lastFirst) => {
    it('keeps the Odometer readings in order when a Refueling and an Expense are edited', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        const refueling = await createRefueling(jana, vehicleId, refuelingAt('2026-03-01T08:00:00', 50120), NOW);
        const later = { dateTime: '2026-03-10T18:30:00' };
        const { id } = await createExpense(jana, vehicleId, expense(stk, { ...later, odometer: 50800 }), NOW);

        const outcomes = await raceForVehicle(
            vehicleId,
            [
                () => updateRefueling(jana, refueling.id, refuelingAt('2026-03-01T08:00:00', 50700), LATER),
                () => updateExpense(jana, id, expense(stk, { ...later, odometer: 50500 }), LATER)
            ],
            { lastFirst }
        );

        expectOneSucceeded(outcomes, [RefuelingsErrorCode.ODOMETER_TOO_HIGH, ExpensesErrorCode.ODOMETER_TOO_LOW]);
        const refueled = outcomes[0].status === 'fulfilled';
        expect((await listRefuelings(jana, { vehicleId, page: 0, pageSize: 100, fuel: null })).items).toEqual([
            expect.objectContaining({ odometer: refueled ? 50700 : 50120 })
        ]);
        expect((await listAll(jana, vehicleId)).items).toEqual([expect.objectContaining({ odometer: refueled ? 50800 : 50500 })]);
    });

    it('never leaves an Expense in a Category that is deleted', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk, service } = await createOctavia(jana);
        const { id } = await createExpense(jana, vehicleId, expense(stk), NOW);

        const outcomes = await raceForVehicle(
            vehicleId,
            [() => deleteCategory(jana, service), () => updateExpense(jana, id, expense(service), LATER)],
            { lastFirst }
        );

        expectOneSucceeded(outcomes, [CategoriesErrorCode.CATEGORY_IN_USE, ExpensesErrorCode.CATEGORY_NOT_FOUND]);
        const deleted = outcomes[0].status === 'fulfilled';
        expect((await listCategories(jana, vehicleId, NOW)).map(({ name }) => name)).toEqual(deleted ? ['STK'] : ['Servis', 'STK']);
        expect((await listAll(jana, vehicleId)).items).toEqual([expect.objectContaining({ id, categoryName: deleted ? 'STK' : 'Servis' })]);
    });

    it('deletes an Expense that is being edited', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        const { id } = await createExpense(jana, vehicleId, expense(stk), NOW);

        const [edited, deleted] = await raceForVehicle(
            vehicleId,
            [() => updateExpense(jana, id, expense(stk, { price: '1' }), LATER), () => deleteExpense(jana, id)],
            { lastFirst }
        );

        expectSucceededOrRefused(edited, ExpensesErrorCode.EXPENSE_NOT_FOUND);
        expect(deleted).toMatchObject({ status: 'fulfilled' });
        expect((await listAll(jana, vehicleId)).total).toBe(0);
    });
});

describe('ownership', () => {
    it("treats another User's Vehicle and Category as if they did not exist", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const { vehicleId, stk } = await createOctavia(jana);
        const peters = await createOctavia(peter);
        await createExpense(jana, vehicleId, expense(stk), NOW);

        await expect(listAll(peter, vehicleId)).rejects.toMatchObject({ code: ExpensesErrorCode.VEHICLE_NOT_FOUND });
        await expect(createExpense(peter, vehicleId, expense(stk), NOW)).rejects.toMatchObject({
            code: ExpensesErrorCode.VEHICLE_NOT_FOUND
        });
        // Peter's own Vehicle with Jana's Category.
        await expect(createExpense(peter, peters.vehicleId, expense(stk), NOW)).rejects.toMatchObject({
            code: ExpensesErrorCode.CATEGORY_NOT_FOUND
        });
        expect((await listAll(jana, vehicleId)).total).toBe(1);
        expect((await listAll(peter, peters.vehicleId)).total).toBe(0);
    });

    it("treats another User's Expense as if it did not exist, and leaves it unchanged", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const { vehicleId, stk } = await createOctavia(jana);
        const { id } = await createExpense(jana, vehicleId, expense(stk), NOW);

        await expect(updateExpense(peter, id, expense(stk, { price: '1' }), LATER)).rejects.toMatchObject({
            code: ExpensesErrorCode.EXPENSE_NOT_FOUND
        });
        await expect(deleteExpense(peter, id)).rejects.toMatchObject({ code: ExpensesErrorCode.EXPENSE_NOT_FOUND });
        expect((await listAll(jana, vehicleId)).items).toEqual([expect.objectContaining({ id, price: '120.00' })]);
    });

    it('refuses a Vehicle or Expense that does not exist', async () => {
        const jana = await createUser('jana');
        const { stk } = await createOctavia(jana);

        await expect(listAll(jana, MISSING_ID)).rejects.toMatchObject({ code: ExpensesErrorCode.VEHICLE_NOT_FOUND });
        await expect(createExpense(jana, MISSING_ID, expense(stk), NOW)).rejects.toMatchObject({
            code: ExpensesErrorCode.VEHICLE_NOT_FOUND
        });
        await expect(updateExpense(jana, MISSING_ID, expense(stk), NOW)).rejects.toMatchObject({
            code: ExpensesErrorCode.EXPENSE_NOT_FOUND
        });
    });
});

describe('Odometer reading in a Category with a distance interval', () => {
    it('is required on create and on edit, and not in a Category with only a time interval', async () => {
        const jana = await createUser('jana');
        const { vehicleId, stk } = await createOctavia(jana);
        const { id: oil } = await createCategory(
            jana,
            vehicleId,
            { name: 'Olej', serviceIntervalKm: 15_000, serviceIntervalMonths: 12 },
            NOW
        );
        const { id: yearly } = await createCategory(
            jana,
            vehicleId,
            { name: 'Diaľničná známka', serviceIntervalKm: null, serviceIntervalMonths: 12 },
            NOW
        );

        await expect(createExpense(jana, vehicleId, expense(oil), NOW)).rejects.toMatchObject({
            code: ExpensesErrorCode.ODOMETER_REQUIRED
        });
        const { id } = await createExpense(jana, vehicleId, expense(oil, { odometer: 50_000 }), NOW);
        await createExpense(jana, vehicleId, expense(yearly), NOW);

        await expect(updateExpense(jana, id, expense(oil), LATER)).rejects.toMatchObject({ code: ExpensesErrorCode.ODOMETER_REQUIRED });
        // Moving it to a Category without a distance interval lets the reading go.
        await updateExpense(jana, id, expense(stk), LATER);
        // And moving it back without a reading is refused.
        await expect(updateExpense(jana, id, expense(oil), LATER)).rejects.toMatchObject({ code: ExpensesErrorCode.ODOMETER_REQUIRED });
        expect((await listAll(jana, vehicleId)).items.map(({ categoryId, odometer }) => ({ categoryId, odometer }))).toEqual([
            { categoryId: yearly, odometer: undefined },
            { categoryId: stk, odometer: undefined }
        ]);
    });
});
