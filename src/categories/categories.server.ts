import type { SessionUser } from '../auth/auth.types';
import { byName } from '../by-name';
import { db } from '../db.server';
import { fromDbDateTime, toDbDateTime } from '../date-time.server';
import type { Prisma } from '../generated/prisma/client';
import { lockOwnVehicle } from '../vehicles/vehicles.server';
import { CategoriesError, CategoriesErrorCode } from './categories.errors';
import type { CategoryInput } from './categories.schema';
import { serviceStatus, type ServiceStatus } from './service-status';

// Every query here is limited to the acting User's own Vehicles. Nobody else, an Admin included, can see or change them.
// Every change takes the Vehicle's lock (`lockOwnVehicle`), as Expenses do, so a Category cannot be deleted while an
// Expense is being added to it, and two Categories of the same name cannot be added at once.

/**
 * One Category of a Vehicle, as its edit page and the Výdavky page show it. Optional values are undefined when missing,
 * as the Table's rows cannot hold null.
 */
export type CategoryListItem = {
    id: string;
    name: string;
    /** How many Expenses it has: it can be deleted only when it has none. */
    expenseCount: number;
    /** The distance part of its Service interval, in km. Its Expenses must then have an Odometer reading. */
    serviceIntervalKm: number | undefined;
    /** The time part of its Service interval, in months. */
    serviceIntervalMonths: number | undefined;
    /** Its Service status at the `now` it was listed at, or undefined without a Service interval. */
    serviceStatus: ServiceStatus | undefined;
};

/** A Vehicle's Categories, by name, each with its Service status at the wall-clock `now`. */
export async function listCategories(actor: SessionUser, vehicleId: string, now: string): Promise<CategoryListItem[]> {
    const vehicle = await db.vehicle.findFirst({
        where: { id: vehicleId, userId: actor.id },
        select: {
            categories: {
                select: {
                    id: true,
                    name: true,
                    serviceIntervalKm: true,
                    serviceIntervalMonths: true,
                    _count: { select: { expenses: true } }
                }
            }
        }
    });
    if (!vehicle) {
        throw new CategoriesError(CategoriesErrorCode.VEHICLE_NOT_FOUND);
    }
    // A later record never has a lower Odometer reading, so the highest reading in a Category is that of its latest
    // Expense with one, and the Vehicle's current odometer is its highest reading of any kind.
    const [latest, refuelings] = await db.$transaction([
        db.expense.groupBy({
            by: ['categoryId'],
            where: { vehicleId },
            orderBy: { categoryId: 'asc' },
            _max: { dateTime: true, odometer: true }
        }),
        db.refueling.aggregate({ where: { vehicleId }, _max: { odometer: true } })
    ]);
    const latestOf = new Map(latest.map(({ categoryId, _max }) => [categoryId, _max]));
    const readings = [refuelings._max.odometer, ...latest.map(({ _max }) => _max?.odometer)].filter((reading) => reading != null);
    const currentOdometer = readings.length > 0 ? Math.max(...readings) : null;

    return vehicle.categories
        .map(({ id, name, serviceIntervalKm, serviceIntervalMonths, _count }) => {
            const latestExpense = latestOf.get(id);
            const status = serviceStatus(
                { km: serviceIntervalKm, months: serviceIntervalMonths },
                {
                    latestDateTime: latestExpense?.dateTime ? fromDbDateTime(latestExpense.dateTime) : null,
                    latestReading: latestExpense?.odometer ?? null,
                    currentOdometer
                },
                now
            );
            return {
                id,
                name,
                expenseCount: _count.expenses,
                serviceIntervalKm: serviceIntervalKm ?? undefined,
                serviceIntervalMonths: serviceIntervalMonths ?? undefined,
                serviceStatus: status ?? undefined
            };
        })
        .sort((a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id));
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
        if (!(await lockOwnVehicle(tx, actor, vehicleId))) {
            throw new CategoriesError(CategoriesErrorCode.VEHICLE_NOT_FOUND);
        }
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
