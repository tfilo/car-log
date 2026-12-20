import { describe, expect, it } from 'vitest';
import { expectOneSucceeded, raceForVehicle } from '../../test/race';
import { createTestUser } from '../../test/test-user';
import { createTestVehicle } from '../../test/test-vehicle';
import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Fuel } from '../generated/prisma/client';
import { createExpense, deleteExpense } from '../expenses/expenses.server';
import { createRefueling } from '../refuelings/refuelings.server';
import { deleteVehicle } from '../vehicles/vehicles.server';
import { CategoriesErrorCode } from './categories.errors';
import { createCategory, deleteCategory, listCategories, updateCategory } from './categories.server';
import { ServiceStatus } from './service-status';

const NOW = '2026-12-12T10:00:00';
const LATER = '2026-12-13T08:30:00';
const MISSING_ID = '0193a5e2-7c1d-7000-8000-000000000000';
const NO_INTERVAL = { serviceIntervalKm: null, serviceIntervalMonths: null };
/** How `listCategories` shows a Category without a Service interval. */
const LISTED_WITHOUT_INTERVAL = {
    serviceInterval: { km: null, months: null },
    serviceStatus: null,
    serviceRemaining: { km: null, days: null }
};

/** An Expense of 120 EUR in the Category, with no description and no Odometer reading. */
async function addExpense(owner: SessionUser, vehicleId: string, categoryId: string) {
    return createExpense(
        owner,
        vehicleId,
        { categoryId, price: '120', description: null, odometer: null, dateTime: '2026-03-01T14:05:00' },
        NOW
    );
}

describe('createCategory and listCategories', () => {
    it('gives a new Vehicle no Categories', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);

        expect(await listCategories(jana, vehicleId, NOW)).toEqual([]);
    });

    it('adds Categories and lists them by name in Slovak order, ignoring letter case, with how many Expenses each has', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const tyres = await createCategory(jana, vehicleId, { name: 'Pneumatiky', ...NO_INTERVAL }, NOW);
        const stk = await createCategory(jana, vehicleId, { name: 'STK', ...NO_INTERVAL }, NOW);
        const insurance = await createCategory(jana, vehicleId, { name: 'poistenie', ...NO_INTERVAL }, NOW);
        const service = await createCategory(jana, vehicleId, { name: 'Šerviz', ...NO_INTERVAL }, NOW);
        await addExpense(jana, vehicleId, stk.id);
        await addExpense(jana, vehicleId, stk.id);

        expect(await listCategories(jana, vehicleId, NOW)).toEqual([
            { id: tyres.id, name: 'Pneumatiky', expenseCount: 0, ...LISTED_WITHOUT_INTERVAL },
            { id: insurance.id, name: 'poistenie', expenseCount: 0, ...LISTED_WITHOUT_INTERVAL },
            { id: stk.id, name: 'STK', expenseCount: 2, ...LISTED_WITHOUT_INTERVAL },
            { id: service.id, name: 'Šerviz', expenseCount: 0, ...LISTED_WITHOUT_INTERVAL }
        ]);
    });

    it('stores the creation time from `now`', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);

        const { id } = await createCategory(jana, vehicleId, { name: 'STK', ...NO_INTERVAL }, NOW);

        expect(await db.category.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        });
    });

    it('refuses a name the Vehicle already has, whatever its letter case, but allows it on another Vehicle', async () => {
        const jana = await createTestUser('jana', NOW);
        const octavia = await createTestVehicle(jana, NOW);
        const fabia = await createTestVehicle(jana, NOW);
        await createCategory(jana, octavia, { name: 'Servis', ...NO_INTERVAL }, NOW);

        await expect(createCategory(jana, octavia, { name: 'SERVIS', ...NO_INTERVAL }, NOW)).rejects.toMatchObject({
            code: CategoriesErrorCode.DUPLICATE_NAME
        });
        await createCategory(jana, fabia, { name: 'Servis', ...NO_INTERVAL }, NOW);
    });

    it("deletes a Vehicle's Categories and Expenses with it", async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const { id } = await createCategory(jana, vehicleId, { name: 'STK', ...NO_INTERVAL }, NOW);
        await addExpense(jana, vehicleId, id);

        await deleteVehicle(jana, vehicleId);

        expect(await db.category.count()).toBe(0);
        expect(await db.expense.count()).toBe(0);
    });
});

describe('updateCategory', () => {
    it('edits a Category at any time, also while it has Expenses, and keeps its creation time', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const { id } = await createCategory(jana, vehicleId, { name: 'Servs', ...NO_INTERVAL }, NOW);
        await addExpense(jana, vehicleId, id);

        await updateCategory(jana, id, { name: 'Servis', ...NO_INTERVAL }, LATER);

        expect(await listCategories(jana, vehicleId, NOW)).toEqual([{ id, name: 'Servis', expenseCount: 1, ...LISTED_WITHOUT_INTERVAL }]);
        expect(await db.category.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(LATER)
        });
    });

    it("lets a Category change only its own name's letter case, but refuses another Category's name", async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const { id } = await createCategory(jana, vehicleId, { name: 'stk', ...NO_INTERVAL }, NOW);
        await createCategory(jana, vehicleId, { name: 'Servis', ...NO_INTERVAL }, NOW);

        await updateCategory(jana, id, { name: 'STK', ...NO_INTERVAL }, LATER);
        await expect(updateCategory(jana, id, { name: 'servis', ...NO_INTERVAL }, LATER)).rejects.toMatchObject({
            code: CategoriesErrorCode.DUPLICATE_NAME
        });
        expect((await listCategories(jana, vehicleId, NOW)).map(({ name }) => name)).toEqual(['Servis', 'STK']);
    });
});

describe.each([
    ['the first one starts first', false],
    ['the other one starts first', true]
])('two renames at the same moment, when %s', (_, lastFirst) => {
    it('refuses one of two Categories renamed to the same name', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const stk = await createCategory(jana, vehicleId, { name: 'STK', ...NO_INTERVAL }, NOW);
        const tyres = await createCategory(jana, vehicleId, { name: 'Pneumatiky', ...NO_INTERVAL }, NOW);

        const outcomes = await raceForVehicle(
            vehicleId,
            [
                () => updateCategory(jana, stk.id, { name: 'Servis', ...NO_INTERVAL }, LATER),
                () => updateCategory(jana, tyres.id, { name: 'SERVIS', ...NO_INTERVAL }, LATER)
            ],
            { lastFirst }
        );

        expectOneSucceeded(outcomes, CategoriesErrorCode.DUPLICATE_NAME);
        expect((await listCategories(jana, vehicleId, NOW)).map(({ name }) => name)).toEqual(
            outcomes[0].status === 'fulfilled' ? ['Pneumatiky', 'Servis'] : ['SERVIS', 'STK']
        );
    });
});

describe('deleteCategory', () => {
    it('deletes a Category that has no Expenses, and refuses to delete it again', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const { id } = await createCategory(jana, vehicleId, { name: 'STK', ...NO_INTERVAL }, NOW);

        await deleteCategory(jana, id);

        expect(await listCategories(jana, vehicleId, NOW)).toEqual([]);
        await expect(deleteCategory(jana, id)).rejects.toMatchObject({ code: CategoriesErrorCode.CATEGORY_NOT_FOUND });
    });

    it('refuses to delete a Category while it has Expenses, and deletes it once they are gone', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const { id } = await createCategory(jana, vehicleId, { name: 'STK', ...NO_INTERVAL }, NOW);
        const expense = await addExpense(jana, vehicleId, id);

        await expect(deleteCategory(jana, id)).rejects.toMatchObject({ code: CategoriesErrorCode.CATEGORY_IN_USE });
        expect(await listCategories(jana, vehicleId, NOW)).toEqual([{ id, name: 'STK', expenseCount: 1, ...LISTED_WITHOUT_INTERVAL }]);

        await deleteExpense(jana, expense.id);
        await deleteCategory(jana, id);
        expect(await listCategories(jana, vehicleId, NOW)).toEqual([]);
    });
});

describe('ownership', () => {
    it("treats another User's Vehicle as if it did not exist", async () => {
        const jana = await createTestUser('jana', NOW);
        const peter = await createTestUser('peter', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        await createCategory(jana, vehicleId, { name: 'STK', ...NO_INTERVAL }, NOW);

        await expect(listCategories(peter, vehicleId, NOW)).rejects.toMatchObject({ code: CategoriesErrorCode.VEHICLE_NOT_FOUND });
        await expect(createCategory(peter, vehicleId, { name: 'Servis', ...NO_INTERVAL }, NOW)).rejects.toMatchObject({
            code: CategoriesErrorCode.VEHICLE_NOT_FOUND
        });
        expect((await listCategories(jana, vehicleId, NOW)).map(({ name }) => name)).toEqual(['STK']);
    });

    it("treats another User's Category as if it did not exist, and leaves it unchanged", async () => {
        const jana = await createTestUser('jana', NOW);
        const peter = await createTestUser('peter', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const { id } = await createCategory(jana, vehicleId, { name: 'STK', ...NO_INTERVAL }, NOW);

        await expect(updateCategory(peter, id, { name: 'Servis', ...NO_INTERVAL }, LATER)).rejects.toMatchObject({
            code: CategoriesErrorCode.CATEGORY_NOT_FOUND
        });
        await expect(deleteCategory(peter, id)).rejects.toMatchObject({ code: CategoriesErrorCode.CATEGORY_NOT_FOUND });
        expect(await listCategories(jana, vehicleId, NOW)).toEqual([{ id, name: 'STK', expenseCount: 0, ...LISTED_WITHOUT_INTERVAL }]);
    });

    it('refuses a Vehicle or Category that does not exist', async () => {
        const jana = await createTestUser('jana', NOW);

        await expect(listCategories(jana, MISSING_ID, NOW)).rejects.toMatchObject({ code: CategoriesErrorCode.VEHICLE_NOT_FOUND });
        await expect(createCategory(jana, MISSING_ID, { name: 'STK', ...NO_INTERVAL }, NOW)).rejects.toMatchObject({
            code: CategoriesErrorCode.VEHICLE_NOT_FOUND
        });
        await expect(updateCategory(jana, MISSING_ID, { name: 'STK', ...NO_INTERVAL }, NOW)).rejects.toMatchObject({
            code: CategoriesErrorCode.CATEGORY_NOT_FOUND
        });
        await expect(deleteCategory(jana, MISSING_ID)).rejects.toMatchObject({ code: CategoriesErrorCode.CATEGORY_NOT_FOUND });
    });
});

describe('Service interval and Service status', () => {
    /** An Expense in the Category at a date and time, with an Odometer reading or none. */
    async function addExpenseAt(owner: SessionUser, vehicleId: string, categoryId: string, dateTime: string, odometer: number | null) {
        await createExpense(owner, vehicleId, { categoryId, price: '50', description: null, odometer, dateTime }, NOW);
    }

    it('stores an interval in km, in months, both or neither, and changes it at any time', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const { id } = await createCategory(jana, vehicleId, { name: 'Olej', serviceIntervalKm: 15_000, serviceIntervalMonths: 12 }, NOW);
        const intervalOf = async () => {
            const [category] = await listCategories(jana, vehicleId, NOW);
            return category.serviceInterval;
        };

        expect(await intervalOf()).toEqual({ km: 15_000, months: 12 });
        await updateCategory(jana, id, { name: 'Olej', serviceIntervalKm: null, serviceIntervalMonths: 24 }, LATER);
        expect(await intervalOf()).toEqual({ km: null, months: 24 });
        await updateCategory(jana, id, { name: 'Olej', serviceIntervalKm: 20_000, serviceIntervalMonths: null }, LATER);
        expect(await intervalOf()).toEqual({ km: 20_000, months: null });
        await updateCategory(jana, id, { name: 'Olej', ...NO_INTERVAL }, LATER);
        expect(await intervalOf()).toEqual({ km: null, months: null });
    });

    it('lists each Category with its status at `now`, and none for a Category without an interval', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const { id: never } = await createCategory(
            jana,
            vehicleId,
            { name: 'A nikdy', serviceIntervalKm: null, serviceIntervalMonths: 12 },
            NOW
        );
        const { id: none } = await createCategory(jana, vehicleId, { name: 'B bez intervalu', ...NO_INTERVAL }, NOW);
        const { id: oil } = await createCategory(
            jana,
            vehicleId,
            { name: 'C olej', serviceIntervalKm: 15_000, serviceIntervalMonths: 24 },
            NOW
        );
        const { id: vignette } = await createCategory(
            jana,
            vehicleId,
            { name: 'D známka', serviceIntervalKm: null, serviceIntervalMonths: 12 },
            NOW
        );
        await addExpenseAt(jana, vehicleId, none, '2020-01-01T08:00:00', null);
        // Oil was changed at 30 000 km and again at 44 500 km. Counted from the first, it would be Due soon (45 000 km).
        await addExpenseAt(jana, vehicleId, oil, '2026-01-10T08:00:00', 30_000);
        await addExpenseAt(jana, vehicleId, oil, '2026-06-10T08:00:00', 44_500);
        // The latest Expense of the vignette is the one that counts, not the first.
        await addExpenseAt(jana, vehicleId, vignette, '2025-11-01T08:00:00', null);
        await addExpenseAt(jana, vehicleId, vignette, '2026-02-01T08:00:00', null);

        const statuses = async (now: string) =>
            Object.fromEntries((await listCategories(jana, vehicleId, now)).map(({ id, serviceStatus }) => [id, serviceStatus]));

        expect(await statuses('2026-07-01T08:00:00')).toEqual({
            [never]: ServiceStatus.NEVER_RECORDED,
            [none]: null,
            [oil]: ServiceStatus.OK,
            [vignette]: ServiceStatus.OK
        });
        // The vignette runs out 12 months after 1.2.2026, so it is Due soon from 2.1.2027.
        expect((await statuses('2027-01-02T08:00:00'))[vignette]).toBe(ServiceStatus.DUE_SOON);
        expect((await statuses('2027-02-01T08:00:00'))[vignette]).toBe(ServiceStatus.OVERDUE);
    });

    it("measures the distance against the Vehicle's highest reading of any kind", async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const { id: oil } = await createCategory(
            jana,
            vehicleId,
            { name: 'Olej', serviceIntervalKm: 15_000, serviceIntervalMonths: null },
            NOW
        );
        const { id: stk } = await createCategory(jana, vehicleId, { name: 'STK', ...NO_INTERVAL }, NOW);
        const statusOfOil = async () => (await listCategories(jana, vehicleId, NOW)).find(({ id }) => id === oil)?.serviceStatus;
        await addExpenseAt(jana, vehicleId, oil, '2026-01-10T08:00:00', 40_000);

        expect(await statusOfOil()).toBe(ServiceStatus.OK);
        // An Expense in another Category moves the odometer on to 54 000 km: 1 000 km before 55 000 km.
        await addExpenseAt(jana, vehicleId, stk, '2026-03-01T08:00:00', 54_000);
        expect(await statusOfOil()).toBe(ServiceStatus.DUE_SOON);
        // A Refueling moves it on to 55 000 km.
        await createRefueling(
            jana,
            vehicleId,
            {
                fuel: Fuel.PETROL,
                amount: '40',
                totalCost: '64',
                odometer: 55_000,
                dateTime: '2026-04-01T08:00:00',
                fullTank: true,
                missed: false,
                location: null
            },
            NOW
        );
        expect(await statusOfOil()).toBe(ServiceStatus.OVERDUE);
    });

    it('counts the distance from 0 km while no Expense of the Category has a reading', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        // The interval was added after an Expense without a reading was recorded.
        const { id } = await createCategory(jana, vehicleId, { name: 'Olej', ...NO_INTERVAL }, NOW);
        await addExpenseAt(jana, vehicleId, id, '2026-06-01T08:00:00', null);
        await updateCategory(jana, id, { name: 'Olej', serviceIntervalKm: 1_000, serviceIntervalMonths: 12 }, NOW);
        await createRefueling(
            jana,
            vehicleId,
            {
                fuel: Fuel.PETROL,
                amount: '40',
                totalCost: '64',
                odometer: 90_000,
                dateTime: '2026-07-01T08:00:00',
                fullTank: true,
                missed: false,
                location: null
            },
            NOW
        );

        const [category] = await listCategories(jana, vehicleId, '2026-12-01T08:00:00');
        expect(category.serviceStatus).toBe(ServiceStatus.OVERDUE);
        expect(category.serviceRemaining).toEqual({ km: -89_000, days: 182 });
    });

    it('counts a Category without Expenses from 0 km and from the First registration', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW, { firstRegistration: '2025-01-15' });
        const { id: oil } = await createCategory(
            jana,
            vehicleId,
            { name: 'Olej', serviceIntervalKm: 15_000, serviceIntervalMonths: null },
            NOW
        );
        const { id: stk } = await createCategory(jana, vehicleId, { name: 'STK', serviceIntervalKm: null, serviceIntervalMonths: 24 }, NOW);
        const listed = async (now: string) =>
            Object.fromEntries(
                (await listCategories(jana, vehicleId, now)).map(({ id, serviceStatus, serviceRemaining }) => [
                    id,
                    { serviceStatus, serviceRemaining }
                ])
            );

        // No reading of the Vehicle yet: the distance part has nothing to measure to.
        expect((await listed('2026-06-01T08:00:00'))[oil].serviceStatus).toBe(ServiceStatus.NEVER_RECORDED);
        await createRefueling(
            jana,
            vehicleId,
            {
                fuel: Fuel.PETROL,
                amount: '40',
                totalCost: '64',
                odometer: 14_200,
                dateTime: '2026-05-01T08:00:00',
                fullTank: true,
                missed: false,
                location: null
            },
            NOW
        );

        // Due at 15 000 km and on 15.1.2027.
        expect(await listed('2026-06-01T08:00:00')).toEqual({
            [oil]: { serviceStatus: ServiceStatus.DUE_SOON, serviceRemaining: { km: 800, days: null } },
            [stk]: { serviceStatus: ServiceStatus.OK, serviceRemaining: { km: null, days: 228 } }
        });
        expect((await listed('2027-01-15T00:00:00'))[stk].serviceStatus).toBe(ServiceStatus.OVERDUE);
    });
});
