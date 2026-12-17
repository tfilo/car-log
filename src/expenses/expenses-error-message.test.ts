import { expect, it } from 'vitest';
import { i18n } from '../i18n';
import { ExpensesErrorCode } from './expenses.errors';
import { expensesErrorMessage } from './expenses-error-message';

it('expensesErrorMessage uses the messages of Expenses', () => {
    expect(expensesErrorMessage(i18n.t, ExpensesErrorCode.EXPENSE_NOT_FOUND)).toBe('Výdavok už neexistuje.');
});
