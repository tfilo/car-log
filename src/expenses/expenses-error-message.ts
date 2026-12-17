import { odometerErrorMessageFor } from '../odometer/odometer-error-message';
import type { ExpensesErrorCode } from './expenses.errors';

/** The translated message of a refused or failed action on Expenses. */
export const expensesErrorMessage = odometerErrorMessageFor<ExpensesErrorCode>('expenses');
