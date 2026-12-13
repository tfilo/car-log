import { describe, expect, it } from 'vitest';
import { i18n } from '../i18n';
import { RefuelingsErrorCode } from './refuelings.errors';
import { refuelingsErrorMessage } from './refuelings-error-message';
import { formatAmount, formatCost, formatDateTime, formatOdometer, formatUnitPrice, toTypedDecimal } from './refuelings-format';

// sk-SK separates thousands with a no-break space.
const NBSP = ' ';

describe('Slovak formatting', () => {
    it('shows a wall-clock date and time as day.month.year hours:minutes, without leading zeros on the date', () => {
        expect(formatDateTime('2026-03-01T14:05:00')).toBe('1.3.2026 14:05');
        expect(formatDateTime('2026-12-31T09:00:59')).toBe('31.12.2026 09:00');
    });

    it('formats numbers the sk-SK way', () => {
        expect(formatOdometer(50120)).toBe(`50${NBSP}120${NBSP}km`);
        expect(formatAmount('40.500', 'l')).toBe(`40,5${NBSP}l`);
        expect(formatAmount('1234.125', 'kWh')).toBe(`1${NBSP}234,125${NBSP}kWh`);
        expect(formatCost('1065.20')).toBe(`1${NBSP}065,20${NBSP}€`);
        expect(formatUnitPrice('1.610', 'l')).toBe(`1,610${NBSP}€/l`);
    });

    it('turns a stored decimal back into what the User would type', () => {
        expect(toTypedDecimal('40.500')).toBe('40,5');
        expect(toTypedDecimal('65.20')).toBe('65,2');
        expect(toTypedDecimal('25.00')).toBe('25');
        expect(toTypedDecimal('100.000')).toBe('100');
    });
});

describe('refuelingsErrorMessage', () => {
    it('names the record an Odometer reading conflicts with', () => {
        const conflict = { kind: 'REFUELING', dateTime: '2026-03-01T14:05:00', odometer: 50120 } as const;

        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.ODOMETER_TOO_LOW, conflict)).toBe(
            `Musí byť ≥ 50${NBSP}120 km (tankovanie 1.3.2026 14:05)`
        );
        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.ODOMETER_TOO_HIGH, conflict)).toBe(
            `Musí byť ≤ 50${NBSP}120 km (tankovanie 1.3.2026 14:05)`
        );
    });

    it('translates every other refusal by its code alone', () => {
        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.DUPLICATE)).toBe(
            'Tankovanie tohto paliva s rovnakým dátumom a časom už existuje.'
        );
        expect(refuelingsErrorMessage(i18n.t, 'UNEXPECTED')).toBe('Niečo sa pokazilo. Skúste to znova o chvíľu.');
    });
});
