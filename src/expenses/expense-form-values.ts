import { toTypedDecimal } from '../format';
import type { ExpenseFormValues } from './expenses.schema';
import type { ExpenseListItem } from './expenses.server';

/** The form of a new Expense: in `categoryId`, at the wall-clock `now`, with everything else empty. */
export function newExpenseFormValues(categoryId: string, now: string): ExpenseFormValues {
    return { categoryId, price: '', description: '', odometer: '', dateTime: now };
}

/** The form values of a stored Expense, with its price as the User types it (`45,5` rather than `45.50`). */
export function expenseFormValues(expense: ExpenseListItem): ExpenseFormValues {
    return {
        categoryId: expense.categoryId,
        price: toTypedDecimal(expense.price),
        description: expense.description ?? '',
        odometer: expense.odometer === undefined ? '' : String(expense.odometer),
        dateTime: expense.dateTime
    };
}
