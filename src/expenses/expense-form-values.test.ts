import { describe, expect, it } from 'vitest';
import { expenseFormValues, newExpenseFormValues } from './expense-form-values';
import { expenseSchema } from './expenses.schema';

const CATEGORY_ID = '0193a5e2-7c1d-7000-8000-000000000001';

describe('Expense form values', () => {
    it('starts a new Expense in the given Category at the current time, with the optional fields empty', () => {
        expect(newExpenseFormValues(CATEGORY_ID, '2026-12-14T19:30:00')).toEqual({
            categoryId: CATEGORY_ID,
            price: '',
            description: '',
            odometer: '',
            dateTime: '2026-12-14T19:30:00'
        });
    });

    it('fills the form from a stored Expense, as the User would type it, and validates back to the same values', () => {
        const stored = {
            id: '0193a5e2-7c1d-7000-8000-000000000002',
            categoryId: CATEGORY_ID,
            categoryName: 'STK',
            price: '45.50',
            description: undefined,
            odometer: undefined,
            dateTime: '2026-03-01T14:05:00'
        };

        const values = expenseFormValues(stored);

        expect(values).toEqual({ categoryId: CATEGORY_ID, price: '45,5', description: '', odometer: '', dateTime: '2026-03-01T14:05:00' });
        expect(expenseSchema.parse(values)).toEqual({
            categoryId: CATEGORY_ID,
            price: '45.5',
            description: null,
            odometer: null,
            dateTime: '2026-03-01T14:05:00'
        });
        expect(expenseFormValues({ ...stored, description: 'Emisná kontrola', odometer: 50120 })).toMatchObject({
            description: 'Emisná kontrola',
            odometer: '50120'
        });
    });
});
