// Server functions for the Výdavky page. Each one resolves the session, validates its input with the shared schema,
// calls the Expense services with the current wall-clock time, and turns a refused operation into an error code that
// the page translates; an odometer refusal also names the record it conflicts with. Their bodies run only on the server.
import { createServerFn } from '@tanstack/react-start';
import { toResult, type ActionResult } from '../action-result';
import type { SessionUser } from '../auth/auth.types';
import { readSessionUser } from '../auth/session-cookie.server';
import type { OdometerRecord } from '../odometer/odometer-record';
import { wallClockNow } from '../wall-clock';
import { ExpensesError, ExpensesErrorCode, isExpensesError } from './expenses.errors';
import { createExpenseSchema, expenseIdSchema, listExpensesSchema, updateExpenseSchema } from './expenses.schema';
import { createExpense, deleteExpense, listExpenses, updateExpense, type ExpensesPage } from './expenses.server';

/** The outcome of an action on Expenses: its value, or why it was refused and, for an odometer refusal, the conflicting record. */
export type ExpensesResult<T> = ActionResult<T, ExpensesErrorCode, OdometerRecord>;

/** The logged-in User who owns the Vehicles. Without a session the request is refused. */
async function requireOwner(): Promise<SessionUser> {
    const user = await readSessionUser();
    if (!user) {
        throw new ExpensesError(ExpensesErrorCode.UNAUTHENTICATED);
    }
    return user;
}

/** Runs an Expense service call, returning a refusal, and the record an odometer refusal names, as a result. */
function expensesResult<T>(action: () => Promise<T>): Promise<ExpensesResult<T>> {
    return toResult(isExpensesError, action, (error) => error.conflict);
}

export const listExpensesFn = createServerFn({ method: 'GET' })
    .validator(listExpensesSchema)
    .handler(({ data }): Promise<ExpensesResult<ExpensesPage>> => expensesResult(async () => listExpenses(await requireOwner(), data)));

export const createExpenseFn = createServerFn({ method: 'POST' })
    .validator(createExpenseSchema)
    .handler(({ data: { vehicleId, ...input } }): Promise<ExpensesResult<{ id: string }>> =>
        expensesResult(async () => createExpense(await requireOwner(), vehicleId, input, wallClockNow()))
    );

export const updateExpenseFn = createServerFn({ method: 'POST' })
    .validator(updateExpenseSchema)
    .handler(({ data: { expenseId, ...input } }): Promise<ExpensesResult<void>> =>
        expensesResult(async () => updateExpense(await requireOwner(), expenseId, input, wallClockNow()))
    );

export const deleteExpenseFn = createServerFn({ method: 'POST' })
    .validator(expenseIdSchema)
    .handler(({ data }): Promise<ExpensesResult<void>> => expensesResult(async () => deleteExpense(await requireOwner(), data.expenseId)));
