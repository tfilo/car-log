import { describe, expect, it } from 'vitest';
import { addDays, addHours, addMinutes, addMonths, daysBetween } from './calendar-date';

describe('addMonths', () => {
    it('adds months across the end of a year, keeping the day and the time', () => {
        expect(addMonths('2026-11-15T10:30:00', 3)).toBe('2027-02-15T10:30:00');
        expect(addMonths('2026-03-15T10:00:00', 12)).toBe('2027-03-15T10:00:00');
        expect(addMonths('2026-03-15T10:00:00', 240)).toBe('2046-03-15T10:00:00');
    });

    it('moves to the last day of a shorter month', () => {
        expect(addMonths('2026-01-31T08:00:00', 1)).toBe('2026-02-28T08:00:00');
        expect(addMonths('2028-01-31T08:00:00', 1)).toBe('2028-02-29T08:00:00');
        expect(addMonths('2026-05-31T08:00:00', 1)).toBe('2026-06-30T08:00:00');
        expect(addMonths('2028-02-29T08:00:00', 12)).toBe('2029-02-28T08:00:00');
    });
});

describe('addDays', () => {
    it('adds and subtracts days across a leap day and the end of a year', () => {
        expect(addDays('2028-02-15T08:00:00', 30)).toBe('2028-03-16T08:00:00');
        expect(addDays('2027-01-20T10:00:00', -30)).toBe('2026-12-21T10:00:00');
        expect(addDays('2028-03-01T00:00:00', -1)).toBe('2028-02-29T00:00:00');
        expect(addDays('2100-03-01T00:00:00', -1)).toBe('2100-02-28T00:00:00');
        expect(addDays('2026-12-31T23:30:00', 1)).toBe('2027-01-01T23:30:00');
    });

    // ADR-0001: wall-clock time ignores daylight saving, so the next day is always at the same time.
    it('ignores daylight saving changes', () => {
        expect(addDays('2026-03-28T02:30:00', 1)).toBe('2026-03-29T02:30:00');
    });
});

describe('daysBetween', () => {
    it('counts calendar days from one date and time to another, ignoring the time of day', () => {
        expect(daysBetween('2026-12-12T23:59:59', '2027-01-01T00:00:00')).toBe(20);
        expect(daysBetween('2026-12-12T10:00:00', '2026-12-12T08:00:00')).toBe(0);
        expect(daysBetween('2028-02-28T10:00:00', '2028-03-01T10:00:00')).toBe(2);
        expect(daysBetween('2026-12-12T10:00:00', '2026-11-01T09:00:00')).toBe(-41);
    });

    it('refuses a value that is not a wall-clock date and time', () => {
        expect(() => daysBetween('2026-02-30T10:00:00', '2026-03-01T10:00:00')).toThrow('Expected a date and time');
        expect(() => daysBetween('2026-03-01T10:00:00', '2026-03-01')).toThrow('Expected a date and time');
    });
});

describe('addHours', () => {
    it('adds and subtracts hours across midnight, month and year ends', () => {
        expect(addHours('2026-12-31T23:30:00', 24)).toBe('2027-01-01T23:30:00');
        expect(addHours('2026-02-28T12:00:00', 13)).toBe('2026-03-01T01:00:00');
        expect(addHours('2026-01-01T01:15:30', -2)).toBe('2025-12-31T23:15:30');
        expect(addHours('2026-01-03T05:00:00', -54)).toBe('2025-12-31T23:00:00');
    });

    // ADR-0001: wall-clock time ignores daylight saving, so 24 hours is always the next day at the same time.
    it('ignores daylight saving changes', () => {
        expect(addHours('2026-03-28T02:30:00', 24)).toBe('2026-03-29T02:30:00');
    });
});

describe('addMinutes', () => {
    it('adds and subtracts minutes across the hour, midnight and the end of a year', () => {
        expect(addMinutes('2026-12-08T10:00:07', 15)).toBe('2026-12-08T10:15:07');
        expect(addMinutes('2026-12-08T10:45:00', 15)).toBe('2026-12-08T11:00:00');
        expect(addMinutes('2026-12-31T23:59:59', 1)).toBe('2027-01-01T00:00:59');
        expect(addMinutes('2027-01-01T00:14:59', -15)).toBe('2026-12-31T23:59:59');
        expect(addMinutes('2026-12-08T10:30:00', -90)).toBe('2026-12-08T09:00:00');
    });
});

describe.each([
    ['addMonths', (value: string) => addMonths(value, 1)],
    ['addDays', (value: string) => addDays(value, 1)],
    ['addHours', (value: string) => addHours(value, 1)],
    ['addMinutes', (value: string) => addMinutes(value, 1)]
])('%s', (_, add) => {
    it.each([
        '2026-02-30T10:00:00',
        '2026-13-01T10:00:00',
        '2026-01-01T25:00:00',
        '2026-01-01',
        '2026-01-01T10:00:00:00',
        '2026-01-01T10:00:00Z',
        'yesterday'
    ])('rejects the invalid date and time %s', (value) => {
        expect(() => add(value)).toThrow(`Expected a date and time as YYYY-MM-DDTHH:mm:ss, got "${value}"`);
    });
});
