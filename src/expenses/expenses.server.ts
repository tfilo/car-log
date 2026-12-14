import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { fromDbDateTime, toDbDateTime } from '../date-time.server';
import type { Prisma } from '../generated/prisma/client';
import { findOdometerConflict } from '../odometer/odometer-history.server';
import { OdometerRecordKind } from '../odometer/odometer-record';
import { lockOwnVehicle } from '../vehicles/vehicles.server';
import { ExpensesError, ExpensesErrorCode } from './expenses.errors';
import type { ExpenseInput, ExpensesPageRequest } from './expenses.schema';

// Every query here is limited to the acting User's own Vehicles. Nobody else, an Admin included, can see or change them.

/**
 * One row of the Výdavky list. The price is a decimal string with a dot (`45.50`), never a float. Optional values are
 * undefined when missing, as the Table's rows cannot hold null.
 */
export type ExpenseListItem = {
    id: string;
    categoryId: string;
    categoryName: string;
    /** In EUR, with 2 decimals. */
    price: string;
    description: string | undefined;
    /** In whole km. */
    odometer: number | undefined;
    /** Wall-clock `YYYY-MM-DDTHH:mm:ss` (ADR-0001). */
    dateTime: string;
};

/** One page of a Vehicle's Expenses, and how many there are on all pages. */
export type ExpensesPage = { items: ExpenseListItem[]; total: number };

/** One page of a Vehicle's Expenses, newest first, of every Category or of one. */
export async function listExpenses(actor: SessionUser, request: ExpensesPageRequest): Promise<ExpensesPage> {
    const { vehicleId, page, pageSize, categoryId } = request;
    if (!(await db.vehicle.findFirst({ where: { id: vehicleId, userId: actor.id }, select: { id: true } }))) {
        throw new ExpensesError(ExpensesErrorCode.VEHICLE_NOT_FOUND);
    }
    const where: Prisma.ExpenseWhereInput = { vehicleId, ...(categoryId === null ? {} : { categoryId }) };
    const [total, rows] = await db.$transaction([
        db.expense.count({ where }),
        db.expense.findMany({
            where,
            // Expenses at the same date and time keep a fixed order, the one added last first.
            orderBy: [{ dateTime: 'desc' }, { id: 'desc' }],
            skip: page * pageSize,
            take: pageSize,
            select: {
                id: true,
                categoryId: true,
                category: { select: { name: true } },
                price: true,
                description: true,
                odometer: true,
                dateTime: true
            }
        })
    ]);
    const items = rows.map(({ category, ...row }) => ({
        ...row,
        categoryName: category.name,
        price: row.price.toFixed(2),
        description: row.description ?? undefined,
        odometer: row.odometer ?? undefined,
        dateTime: fromDbDateTime(row.dateTime)
    }));
    return { items, total };
}

/** The stored form of an Expense's values: the same, with the date and time as Prisma writes it. */
function expenseData(input: ExpenseInput) {
    return { ...input, dateTime: toDbDateTime(input.dateTime) };
}

/**
 * Checks an Expense against the rest of its Vehicle, inside the transaction that writes it, after the Vehicle is
 * locked: its Category must be one of the Vehicle's, it needs an Odometer reading when the Category has a distance
 * Service interval, and a reading, when it has one, must fit the odometer history. `expenseId` is the Expense being
 * edited, or null for a new one.
 */
async function checkExpense(tx: Prisma.TransactionClient, vehicleId: string, input: ExpenseInput, expenseId: string | null) {
    const category = await tx.category.findFirst({ where: { id: input.categoryId, vehicleId }, select: { serviceIntervalKm: true } });
    if (!category) {
        throw new ExpensesError(ExpensesErrorCode.CATEGORY_NOT_FOUND);
    }
    if (input.odometer === null) {
        if (category.serviceIntervalKm !== null) {
            throw new ExpensesError(ExpensesErrorCode.ODOMETER_REQUIRED);
        }
        return;
    }
    const conflict = await findOdometerConflict(
        tx,
        vehicleId,
        { dateTime: input.dateTime, odometer: input.odometer },
        expenseId === null ? null : { kind: OdometerRecordKind.EXPENSE, id: expenseId }
    );
    if (conflict) {
        throw new ExpensesError(ExpensesErrorCode[`ODOMETER_${conflict.bound}`], conflict.record);
    }
}

/** Records an Expense for one of the User's Vehicles. */
export async function createExpense(actor: SessionUser, vehicleId: string, input: ExpenseInput, now: string): Promise<{ id: string }> {
    return db.$transaction(async (tx) => {
        if (!(await lockOwnVehicle(tx, actor, vehicleId))) {
            throw new ExpensesError(ExpensesErrorCode.VEHICLE_NOT_FOUND);
        }
        await checkExpense(tx, vehicleId, input, null);
        return tx.expense.create({
            data: { ...expenseData(input), vehicleId, createdAt: toDbDateTime(now), updatedAt: toDbDateTime(now) },
            select: { id: true }
        });
    });
}

/** Replaces the values of one of the User's Expenses, with the same checks as a new one. Its Vehicle stays the same. */
export async function updateExpense(actor: SessionUser, expenseId: string, input: ExpenseInput, now: string): Promise<void> {
    const existing = await db.expense.findFirst({
        where: { id: expenseId, vehicle: { userId: actor.id } },
        select: { vehicleId: true }
    });
    if (!existing) {
        throw new ExpensesError(ExpensesErrorCode.EXPENSE_NOT_FOUND);
    }
    const { vehicleId } = existing;
    await db.$transaction(async (tx) => {
        // The Vehicle, and with it the Expense, may have been deleted since it was read.
        if (!(await lockOwnVehicle(tx, actor, vehicleId))) {
            throw new ExpensesError(ExpensesErrorCode.EXPENSE_NOT_FOUND);
        }
        await checkExpense(tx, vehicleId, input, expenseId);
        const { count } = await tx.expense.updateMany({
            where: { id: expenseId, vehicleId },
            data: { ...expenseData(input), updatedAt: toDbDateTime(now) }
        });
        if (count === 0) {
            throw new ExpensesError(ExpensesErrorCode.EXPENSE_NOT_FOUND);
        }
    });
}

/** Deletes one of the User's Expenses. Deleting a record cannot break the odometer history, so nothing is checked. */
export async function deleteExpense(actor: SessionUser, expenseId: string): Promise<void> {
    const { count } = await db.expense.deleteMany({ where: { id: expenseId, vehicle: { userId: actor.id } } });
    if (count === 0) {
        throw new ExpensesError(ExpensesErrorCode.EXPENSE_NOT_FOUND);
    }
}
