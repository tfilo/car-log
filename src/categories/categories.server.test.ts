import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Fuel, Role, UserState } from '../generated/prisma/client';
import { createExpense, deleteExpense } from '../expenses/expenses.server';
import { createVehicle, deleteVehicle } from '../vehicles/vehicles.server';
import { CategoriesErrorCode } from './categories.errors';
import { createCategory, deleteCategory, listCategories, renameCategory } from './categories.server';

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

async function createOctavia(owner: SessionUser): Promise<string> {
    const { id } = await createVehicle(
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
    return id;
}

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
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);

        expect(await listCategories(jana, vehicleId)).toEqual([]);
    });

    it('adds Categories and lists them by name, ignoring letter case and accents, with how many Expenses each has', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const tyres = await createCategory(jana, vehicleId, { name: 'Pneumatiky' }, NOW);
        const stk = await createCategory(jana, vehicleId, { name: 'STK' }, NOW);
        const insurance = await createCategory(jana, vehicleId, { name: 'poistenie' }, NOW);
        const service = await createCategory(jana, vehicleId, { name: 'Šerviz' }, NOW);
        await addExpense(jana, vehicleId, stk.id);
        await addExpense(jana, vehicleId, stk.id);

        expect(await listCategories(jana, vehicleId)).toEqual([
            { id: tyres.id, name: 'Pneumatiky', expenseCount: 0 },
            { id: insurance.id, name: 'poistenie', expenseCount: 0 },
            { id: service.id, name: 'Šerviz', expenseCount: 0 },
            { id: stk.id, name: 'STK', expenseCount: 2 }
        ]);
    });

    it('stores the creation time from `now`', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);

        const { id } = await createCategory(jana, vehicleId, { name: 'STK' }, NOW);

        expect(await db.category.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        });
    });

    it('refuses a name the Vehicle already has, whatever its letter case, but allows it on another Vehicle', async () => {
        const jana = await createUser('jana');
        const octavia = await createOctavia(jana);
        const fabia = await createOctavia(jana);
        await createCategory(jana, octavia, { name: 'Servis' }, NOW);

        await expect(createCategory(jana, octavia, { name: 'SERVIS' }, NOW)).rejects.toMatchObject({
            code: CategoriesErrorCode.DUPLICATE_NAME
        });
        await createCategory(jana, fabia, { name: 'Servis' }, NOW);
    });

    it("deletes a Vehicle's Categories and Expenses with it", async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { id } = await createCategory(jana, vehicleId, { name: 'STK' }, NOW);
        await addExpense(jana, vehicleId, id);

        await deleteVehicle(jana, vehicleId);

        expect(await db.category.count()).toBe(0);
        expect(await db.expense.count()).toBe(0);
    });
});

describe('renameCategory', () => {
    it('renames a Category at any time, also while it has Expenses, and keeps its creation time', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { id } = await createCategory(jana, vehicleId, { name: 'Servs' }, NOW);
        await addExpense(jana, vehicleId, id);

        await renameCategory(jana, id, { name: 'Servis' }, LATER);

        expect(await listCategories(jana, vehicleId)).toEqual([{ id, name: 'Servis', expenseCount: 1 }]);
        expect(await db.category.findUnique({ where: { id }, select: { createdAt: true, updatedAt: true } })).toEqual({
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(LATER)
        });
    });

    it("lets a Category change only its own name's letter case, but refuses another Category's name", async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { id } = await createCategory(jana, vehicleId, { name: 'stk' }, NOW);
        await createCategory(jana, vehicleId, { name: 'Servis' }, NOW);

        await renameCategory(jana, id, { name: 'STK' }, LATER);
        await expect(renameCategory(jana, id, { name: 'servis' }, LATER)).rejects.toMatchObject({
            code: CategoriesErrorCode.DUPLICATE_NAME
        });
        expect((await listCategories(jana, vehicleId)).map(({ name }) => name)).toEqual(['Servis', 'STK']);
    });
});

describe('deleteCategory', () => {
    it('deletes a Category that has no Expenses, and refuses to delete it again', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { id } = await createCategory(jana, vehicleId, { name: 'STK' }, NOW);

        await deleteCategory(jana, id);

        expect(await listCategories(jana, vehicleId)).toEqual([]);
        await expect(deleteCategory(jana, id)).rejects.toMatchObject({ code: CategoriesErrorCode.CATEGORY_NOT_FOUND });
    });

    it('refuses to delete a Category while it has Expenses, and deletes it once they are gone', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const { id } = await createCategory(jana, vehicleId, { name: 'STK' }, NOW);
        const expense = await addExpense(jana, vehicleId, id);

        await expect(deleteCategory(jana, id)).rejects.toMatchObject({ code: CategoriesErrorCode.CATEGORY_IN_USE });
        expect(await listCategories(jana, vehicleId)).toEqual([{ id, name: 'STK', expenseCount: 1 }]);

        await deleteExpense(jana, expense.id);
        await deleteCategory(jana, id);
        expect(await listCategories(jana, vehicleId)).toEqual([]);
    });
});

describe('ownership', () => {
    it("treats another User's Vehicle as if it did not exist", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const vehicleId = await createOctavia(jana);
        await createCategory(jana, vehicleId, { name: 'STK' }, NOW);

        await expect(listCategories(peter, vehicleId)).rejects.toMatchObject({ code: CategoriesErrorCode.VEHICLE_NOT_FOUND });
        await expect(createCategory(peter, vehicleId, { name: 'Servis' }, NOW)).rejects.toMatchObject({
            code: CategoriesErrorCode.VEHICLE_NOT_FOUND
        });
        expect((await listCategories(jana, vehicleId)).map(({ name }) => name)).toEqual(['STK']);
    });

    it("treats another User's Category as if it did not exist, and leaves it unchanged", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const vehicleId = await createOctavia(jana);
        const { id } = await createCategory(jana, vehicleId, { name: 'STK' }, NOW);

        await expect(renameCategory(peter, id, { name: 'Servis' }, LATER)).rejects.toMatchObject({
            code: CategoriesErrorCode.CATEGORY_NOT_FOUND
        });
        await expect(deleteCategory(peter, id)).rejects.toMatchObject({ code: CategoriesErrorCode.CATEGORY_NOT_FOUND });
        expect(await listCategories(jana, vehicleId)).toEqual([{ id, name: 'STK', expenseCount: 0 }]);
    });

    it('refuses a Vehicle or Category that does not exist', async () => {
        const jana = await createUser('jana');

        await expect(listCategories(jana, MISSING_ID)).rejects.toMatchObject({ code: CategoriesErrorCode.VEHICLE_NOT_FOUND });
        await expect(createCategory(jana, MISSING_ID, { name: 'STK' }, NOW)).rejects.toMatchObject({
            code: CategoriesErrorCode.VEHICLE_NOT_FOUND
        });
        await expect(renameCategory(jana, MISSING_ID, { name: 'STK' }, NOW)).rejects.toMatchObject({
            code: CategoriesErrorCode.CATEGORY_NOT_FOUND
        });
        await expect(deleteCategory(jana, MISSING_ID)).rejects.toMatchObject({ code: CategoriesErrorCode.CATEGORY_NOT_FOUND });
    });
});
