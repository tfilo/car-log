// Validation shared by the Výdavky page (browser) and the Expense server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { costSchema, dateTimeSchema, optionalOdometerSchema } from '../record-input.schema';
import { vehicleIdSchema } from '../vehicles/vehicles.schema';
import { translated } from '../validation';

/** Names one of the User's Expenses. */
export const expenseIdSchema = z.object({ expenseId: z.uuid({ error: translated('validation.expense.id.invalid') }) });

/** One of the Vehicle's Categories, picked from the list. */
const categoryIdSchema = z.uuid({ error: translated('validation.expense.category.invalid') });

/** The largest price of one Expense, in EUR. */
export const MAX_PRICE = 100_000;

/** The largest description, in characters. */
export const MAX_DESCRIPTION_LENGTH = 500;

/** An optional description, trimmed of surrounding spaces. Left empty, it is stored as none (null). */
const descriptionSchema = z
    .string({ error: translated('validation.expense.description.tooLong') })
    .trim()
    .max(MAX_DESCRIPTION_LENGTH, { error: translated('validation.expense.description.tooLong') })
    .transform((value) => value || null);

/**
 * An Expense as the User enters it to add or edit it: the form's values, with the numbers as typed and `''` for an empty
 * optional field. The server functions take the same values and validate them again. The price stays a decimal
 * string, never a float.
 */
export const expenseSchema = z.object({
    categoryId: categoryIdSchema,
    price: costSchema(MAX_PRICE, 'validation.expense.price.invalid'),
    description: descriptionSchema,
    odometer: optionalOdometerSchema,
    dateTime: dateTimeSchema
});

/**
 * The Expense form's check: `expenseSchema`, and an Odometer reading in a Category with a distance Service interval
 * (`categoriesWithKm`), which counts from one. The server checks the same against the stored Category.
 */
export function expenseFormSchema(categoriesWithKm: ReadonlySet<string>) {
    return expenseSchema.superRefine((expense, context) => {
        if (expense.odometer === null && categoriesWithKm.has(expense.categoryId)) {
            context.addIssue({ code: 'custom', path: ['odometer'], message: translated('expenses.errors.ODOMETER_REQUIRED')() });
        }
    });
}

/** A new Expense for one of the User's Vehicles. */
export const createExpenseSchema = vehicleIdSchema.extend(expenseSchema.shape);

/** New values for one of the User's Expenses. Its Vehicle stays the same; its Category may change to another of the Vehicle's. */
export const updateExpenseSchema = expenseIdSchema.extend(expenseSchema.shape);

/** The largest page of Expenses the list asks for. */
export const MAX_PAGE_SIZE = 100;

/** One page of a Vehicle's Expenses, newest first: of every Category, or of one. `page` counts from 0. */
export const listExpensesSchema = vehicleIdSchema.extend({
    page: z.int().min(0),
    pageSize: z.int().min(1).max(MAX_PAGE_SIZE),
    categoryId: z.uuid().nullable()
});

/** An Expense as the form holds it and the server functions receive it. */
export type ExpenseFormValues = z.input<typeof expenseSchema>;
/** An Expense after validation: the price normalised, empty optional fields as null, the Odometer reading as a number. */
export type ExpenseInput = z.output<typeof expenseSchema>;
/** One page of the list, as the server function receives it. */
export type ExpensesPageRequest = z.output<typeof listExpensesSchema>;
