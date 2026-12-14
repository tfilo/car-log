import type { SessionUser } from '../auth/auth.types';
import { byName } from '../by-name';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import type { Prisma } from '../generated/prisma/client';
import { lockOwnVehicle } from '../vehicles/vehicles.server';
import { CategoriesError, CategoriesErrorCode } from './categories.errors';
import type { CategoryInput } from './categories.schema';

// Every query here is limited to the acting User's own Vehicles. Nobody else, an Admin included, can see or change them.
// Every change takes the Vehicle's lock (`lockOwnVehicle`), as Expenses do, so a Category cannot be deleted while an
// Expense is being added to it, and two Categories of the same name cannot be added at once.

/** One Category of a Vehicle, as its edit page and the Výdavky page show it. */
export type CategoryListItem = {
    id: string;
    name: string;
    /** How many Expenses it has: it can be deleted only when it has none. */
    expenseCount: number;
};

/** A Vehicle's Categories, by name. */
export async function listCategories(actor: SessionUser, vehicleId: string): Promise<CategoryListItem[]> {
    const vehicle = await db.vehicle.findFirst({
        where: { id: vehicleId, userId: actor.id },
        select: { categories: { select: { id: true, name: true, _count: { select: { expenses: true } } } } }
    });
    if (!vehicle) {
        throw new CategoriesError(CategoriesErrorCode.VEHICLE_NOT_FOUND);
    }
    return vehicle.categories
        .map(({ id, name, _count }) => ({ id, name, expenseCount: _count.expenses }))
        .sort((a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id));
}

/**
 * Refuses a name another Category of the Vehicle has, regardless of letter case (the column is citext).
 * `categoryId` is the Category being renamed, or null for a new one.
 */
async function checkName(tx: Prisma.TransactionClient, vehicleId: string, input: CategoryInput, categoryId: string | null) {
    const duplicate = await tx.category.findFirst({
        where: { vehicleId, name: input.name, ...(categoryId === null ? {} : { id: { not: categoryId } }) },
        select: { id: true }
    });
    if (duplicate) {
        throw new CategoriesError(CategoriesErrorCode.DUPLICATE_NAME);
    }
}

/** Adds a Category to one of the User's Vehicles. */
export async function createCategory(actor: SessionUser, vehicleId: string, input: CategoryInput, now: string): Promise<{ id: string }> {
    return db.$transaction(async (tx) => {
        if (!(await lockOwnVehicle(tx, actor, vehicleId))) {
            throw new CategoriesError(CategoriesErrorCode.VEHICLE_NOT_FOUND);
        }
        await checkName(tx, vehicleId, input, null);
        return tx.category.create({
            data: { name: input.name, vehicleId, createdAt: toDbDateTime(now), updatedAt: toDbDateTime(now) },
            select: { id: true }
        });
    });
}

/**
 * Runs `change` on one of the User's Categories, inside a transaction that holds its Vehicle's lock. Someone else's
 * Category, or one deleted in the meantime, is refused as if it did not exist.
 */
async function changeOwnCategory(
    actor: SessionUser,
    categoryId: string,
    change: (tx: Prisma.TransactionClient, vehicleId: string) => Promise<{ count: number }>
): Promise<void> {
    const existing = await db.category.findFirst({ where: { id: categoryId, vehicle: { userId: actor.id } }, select: { vehicleId: true } });
    if (!existing) {
        throw new CategoriesError(CategoriesErrorCode.CATEGORY_NOT_FOUND);
    }
    const { vehicleId } = existing;
    await db.$transaction(async (tx) => {
        // The Vehicle, and with it the Category, may have been deleted since it was read.
        if (!(await lockOwnVehicle(tx, actor, vehicleId))) {
            throw new CategoriesError(CategoriesErrorCode.CATEGORY_NOT_FOUND);
        }
        const { count } = await change(tx, vehicleId);
        if (count === 0) {
            throw new CategoriesError(CategoriesErrorCode.CATEGORY_NOT_FOUND);
        }
    });
}

/** Renames one of the User's Categories. A Category can be renamed at any time, also while it has Expenses. */
export async function renameCategory(actor: SessionUser, categoryId: string, input: CategoryInput, now: string): Promise<void> {
    await changeOwnCategory(actor, categoryId, async (tx, vehicleId) => {
        await checkName(tx, vehicleId, input, categoryId);
        return tx.category.updateMany({ where: { id: categoryId, vehicleId }, data: { name: input.name, updatedAt: toDbDateTime(now) } });
    });
}

/** Deletes one of the User's Categories. A Category that still has Expenses is refused, so no Expense is left without one. */
export async function deleteCategory(actor: SessionUser, categoryId: string): Promise<void> {
    await changeOwnCategory(actor, categoryId, async (tx, vehicleId) => {
        if ((await tx.expense.count({ where: { categoryId } })) > 0) {
            throw new CategoriesError(CategoriesErrorCode.CATEGORY_IN_USE);
        }
        return tx.category.deleteMany({ where: { id: categoryId, vehicleId } });
    });
}
