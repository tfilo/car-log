import { describe, expect, it } from 'vitest';
import { NBSP } from '../format';
import { i18n } from '../i18n';
import { OdometerRecordKind } from '../odometer/odometer-record';
import { ExpensesErrorCode } from './expenses.errors';
import { expensesErrorMessage } from './expenses-error-message';

describe('expensesErrorMessage', () => {
    it('names the Refueling or Expense an Odometer reading conflicts with', () => {
        expect(
            expensesErrorMessage(i18n.t, ExpensesErrorCode.ODOMETER_TOO_LOW, {
                kind: OdometerRecordKind.REFUELING,
                dateTime: '2026-03-01T14:05:00',
                odometer: 50120
            })
        ).toBe(`Musí byť ≥ 50${NBSP}120 km (tankovanie 1.3.2026 14:05)`);
        expect(
            expensesErrorMessage(i18n.t, ExpensesErrorCode.ODOMETER_TOO_HIGH, {
                kind: OdometerRecordKind.EXPENSE,
                dateTime: '2026-03-05T12:00:30',
                odometer: 50500
            })
        ).toBe(`Musí byť ≤ 50${NBSP}500 km (výdavok 5.3.2026 12:00:30)`);
    });

    it('translates every other refusal by its code alone', () => {
        expect(expensesErrorMessage(i18n.t, ExpensesErrorCode.EXPENSE_NOT_FOUND)).toBe('Výdavok už neexistuje.');
        expect(expensesErrorMessage(i18n.t, 'UNEXPECTED')).toBe('Niečo sa pokazilo. Skúste to znova o chvíľu.');
    });
});
