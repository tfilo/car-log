import type { SessionUser } from '../auth/auth.types';
import { byName } from '../by-name';
import { db } from '../db.server';
import { fromDbDateTime, toDbDateTime } from '../date-time.server';
import type { Prisma } from '../generated/prisma/client';
import { currentOdometer } from '../odometer/odometer-history.server';
import { findOwnVehicleOrThrow, lockOwnVehicleOrThrow, ofOwnVehicle } from '../vehicles/vehicle-ownership.server';
import { CategoriesError, CategoriesErrorCode } from './categories.errors';
import type { CategoryInput } from './categories.schema';
import { serviceRemaining, serviceStatus, type ServiceInterval, type ServiceRemaining, type ServiceStatus } from './service-status';

// Every query here is limited to the acting User's own Vehicles. Nobody else, an Admin included, can see or change them.
// Every change takes the Vehicle's lock (`lockOwnVehicle`), as Expenses do, so a Category cannot be deleted while an
// Expense is being added to it, and two Categories of the same name cannot be added at once.

function vehicleNotFound(): CategoriesError {
    return new CategoriesError(CategoriesErrorCode.VEHICLE_NOT_FOUND);
}

function categoryNotFound(): CategoriesError {
    return new CategoriesError(CategoriesErrorCode.CATEGORY_NOT_FOUND);
}

/** One Category of a Vehicle, as its edit page and the Výdavky page show it. */
export type CategoryListItem = {
    id: string;
    name: string;
    /** How many Expenses it has: it can be deleted only when it has none. */
    expenseCount: number;
    /** Its Service interval. With a distance part, its Expenses must have an Odometer reading. */
    serviceInterval: ServiceInterval;
    /** Its Service status at the `now` it was listed at, or null without a Service interval. */
    serviceStatus: ServiceStatus | null;
    /** The km and days left until each part of its Service interval runs out, at the same `now`. */
    serviceRemaining: ServiceRemaining;
};

/** A Vehicle's Categories, and the current odometer their Service status was measured against (null without a reading). */
export type CategoriesWithOdometer = { categories: CategoryListItem[]; odometer: number | null };

/** A Vehicle's Categories, by name, each with its Service status at the wall-clock `now`. */
export async function listCategories(actor: SessionUser, vehicleId: string, now: string): Promise<CategoryListItem[]> {
    return (await categoriesWithOdometer(actor, vehicleId, now)).categories;
}

/** The Categories as `listCategories` gives them, together with the Vehicle's current odometer. */
export async function categoriesWithOdometer(actor: SessionUser, vehicleId: string, now: string): Promise<CategoriesWithOdometer> {
    const vehicle = await findOwnVehicleOrThrow(
        db,
        actor,
        vehicleId,
        {
            categories: {
                select: {
                    id: true,
                    name: true,
                    serviceIntervalKm: true,
                    serviceIntervalMonths: true,
                    _count: { select: { expenses: true } }
                }
            }
        },
        vehicleNotFound
    );
    // A later record never has a lower Odometer reading, so the highest reading in a Category is that of its latest
    // Expense with one.
    const expenseMaxByCategory = await db.expense.groupBy({
        by: ['categoryId'],
        where: { vehicleId },
        _max: { dateTime: true, odometer: true }
    });
    const latestOf = new Map(expenseMaxByCategory.map(({ categoryId, _max }) => [categoryId, _max]));
    const odometer = await currentOdometer(db, vehicleId);

    const categories = vehicle.categories
        .map(({ id, name, serviceIntervalKm, serviceIntervalMonths, _count }) => {
            const latestExpense = latestOf.get(id);
            const serviceInterval = { km: serviceIntervalKm, months: serviceIntervalMonths };
            const history = {
                latestDateTime: latestExpense?.dateTime ? fromDbDateTime(latestExpense.dateTime) : null,
                latestReading: latestExpense?.odometer ?? null,
                currentOdometer: odometer
            };
            return {
                id,
                name,
                expenseCount: _count.expenses,
                serviceInterval,
                serviceStatus: serviceStatus(serviceInterval, history, now),
                serviceRemaining: serviceRemaining(serviceInterval, history, now)
            };
        })
        .sort((a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id));
    return { categories, odometer };
}

/**
 * Refuses a name another Category of the Vehicle has, regardless of letter case (the column is citext).
 * `categoryId` is the Category being edited, or null for a new one.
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
        await lockOwnVehicleOrThrow(tx, actor, vehicleId, vehicleNotFound);
        await checkName(tx, vehicleId, input, null);
        return tx.category.create({
            data: { ...input, vehicleId, createdAt: toDbDateTime(now), updatedAt: toDbDateTime(now) },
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
    const existing = await db.category.findFirst({ where: { id: categoryId, ...ofOwnVehicle(actor) }, select: { vehicleId: true } });
    if (!existing) {
        throw categoryNotFound();
    }
    const { vehicleId } = existing;
    await db.$transaction(async (tx) => {
        // The Vehicle, and with it the Category, may have been deleted since it was read.
        await lockOwnVehicleOrThrow(tx, actor, vehicleId, categoryNotFound);
        const { count } = await change(tx, vehicleId);
        if (count === 0) {
            throw categoryNotFound();
        }
    });
}

/**
 * Changes the name and the Service interval of one of the User's Categories, at any time, also while it has Expenses.
 * Its Expenses stay as they are, even without an Odometer reading under a new distance interval: the reading is
 * required again only when one of them is edited.
 */
export async function updateCategory(actor: SessionUser, categoryId: string, input: CategoryInput, now: string): Promise<void> {
    await changeOwnCategory(actor, categoryId, async (tx, vehicleId) => {
        await checkName(tx, vehicleId, input, categoryId);
        return tx.category.updateMany({ where: { id: categoryId, vehicleId }, data: { ...input, updatedAt: toDbDateTime(now) } });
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
