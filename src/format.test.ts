import { describe, expect, it } from 'vitest';
import { NBSP, formatCost, formatDate, formatDateTime, formatKm, formatOdometer, toTypedDecimal } from './format';

describe('Slovak formatting', () => {
    it('shows a wall-clock date and time as day.month.year hours:minutes, without leading zeros on the date', () => {
        expect(formatDateTime('2026-03-01T14:05:00')).toBe('1.3.2026 14:05');
        expect(formatDateTime('2026-12-31T09:00:00')).toBe('31.12.2026 09:00');
    });

    it('adds the seconds when they are not 0, so two records in the same minute can be told apart', () => {
        expect(formatDateTime('2026-12-31T09:00:59')).toBe('31.12.2026 09:00:59');
        expect(formatDateTime('2026-03-01T14:05:01')).toBe('1.3.2026 14:05:01');
    });

    it.each([['2026-02-30T10:00:00'], ['2026-13-01T10:00:00'], ['2026-03-01T25:00:00'], ['2026-03-01'], ['01.03.2026 10:00:00'], ['']])(
        'refuses %j, which is no wall-clock date and time',
        (value) => {
            expect(() => formatDateTime(value)).toThrow(/Expected a date and time/);
        }
    );

    it('shows a calendar date as day.month.year, without leading zeros', () => {
        expect(formatDate('2026-03-01')).toBe('1.3.2026');
        expect(formatDate('2026-12-31')).toBe('31.12.2026');
    });

    it.each([['2026-02-30'], ['2026-13-01'], ['2026-03-01T10:00:00'], ['01.03.2026'], ['']])(
        'refuses %j, which is no calendar date',
        (value) => {
            expect(() => formatDate(value)).toThrow(/Expected a date/);
        }
    );

    it('formats km and costs the sk-SK way', () => {
        expect(formatKm(50120)).toBe(`50${NBSP}120`);
        expect(formatOdometer(50120)).toBe(`50${NBSP}120${NBSP}km`);
        expect(formatCost('1065.20')).toBe(`1${NBSP}065,20${NBSP}€`);
        expect(formatCost('0.00')).toBe(`0,00${NBSP}€`);
    });

    it('turns a stored decimal back into what the User would type', () => {
        expect(toTypedDecimal('40.500')).toBe('40,5');
        expect(toTypedDecimal('65.20')).toBe('65,2');
        expect(toTypedDecimal('25.00')).toBe('25');
        expect(toTypedDecimal('100.000')).toBe('100');
    });
});
