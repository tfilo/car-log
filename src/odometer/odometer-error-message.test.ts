import { describe, expect, it } from 'vitest';
import { NBSP } from '../format';
import { i18n } from '../i18n';
import { odometerErrorMessageFor } from './odometer-error-message';
import { OdometerRecordKind } from './odometer-record';

describe('odometerErrorMessageFor', () => {
    const errorMessage = odometerErrorMessageFor<'ODOMETER_TOO_LOW' | 'ODOMETER_TOO_HIGH' | 'VEHICLE_NOT_FOUND'>('expenses');

    it('names the Refueling or Expense an Odometer reading conflicts with', () => {
        expect(
            errorMessage(i18n.t, 'ODOMETER_TOO_LOW', {
                kind: OdometerRecordKind.REFUELING,
                dateTime: '2026-03-01T14:05:00',
                odometer: 50120
            })
        ).toBe(`Musí byť ≥ 50${NBSP}120 km (tankovanie 01.03.2026 14:05:00)`);
        expect(
            errorMessage(i18n.t, 'ODOMETER_TOO_HIGH', {
                kind: OdometerRecordKind.EXPENSE,
                dateTime: '2026-03-05T12:00:30',
                odometer: 50500
            })
        ).toBe(`Musí byť ≤ 50${NBSP}500 km (výdavok 05.03.2026 12:00:30)`);
    });

    it('translates every other refusal by its code alone', () => {
        expect(errorMessage(i18n.t, 'VEHICLE_NOT_FOUND')).toBe('Vozidlo už neexistuje.');
        expect(errorMessage(i18n.t, 'UNEXPECTED')).toBe('Niečo sa pokazilo. Skúste to znova o chvíľu.');
    });
});
