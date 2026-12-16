import { describe, expect, it } from 'vitest';
import { customRangeSchema, searchRange, statisticsRequestSchema, statisticsSearchSchema } from './statistics.schema';
import { RangePreset } from './statistics-range';

const REQUIRED = 'Toto pole je povinné.';
const INVALID_DATE = 'Zadajte platný dátum v tvare DD.MM.RRRR.';
const TO_BEFORE_FROM = 'Koniec obdobia nemôže byť pred jeho začiatkom.';
const VEHICLE_ID = '0193a5e2-7c1d-7000-8000-000000000000';

function issuesOf(value: unknown) {
    return customRangeSchema.safeParse(value).error?.issues.map(({ path, message }) => ({ path, message }));
}

describe('customRangeSchema', () => {
    it('accepts two dates, also the same day twice', () => {
        expect(customRangeSchema.parse({ from: '2026-01-01', to: '2026-03-31' })).toEqual({ from: '2026-01-01', to: '2026-03-31' });
        expect(customRangeSchema.parse({ from: '2026-02-28', to: '2026-02-28' })).toEqual({ from: '2026-02-28', to: '2026-02-28' });
    });

    it('requires both dates', () => {
        expect(issuesOf({ from: '', to: '' })).toEqual([
            { path: ['from'], message: REQUIRED },
            { path: ['to'], message: REQUIRED }
        ]);
        expect(issuesOf({})).toEqual([
            { path: ['from'], message: REQUIRED },
            { path: ['to'], message: REQUIRED }
        ]);
    });

    it.each([
        ['February 30', '2026-02-30'],
        ['February 29 outside a leap year', '2025-02-29'],
        ['month 13', '2026-13-01'],
        ['day 0', '2026-01-00'],
        ['a year before 1900', '1899-12-31'],
        ['a year after 2100', '2101-01-01'],
        ['text DateTimeInput cannot read', 'UNKNOWN'],
        ['the Slovak format', '01.03.2026'],
        ['a missing day', '2026-03'],
        ['a time', '2026-03-01T08:00:00'],
        ['an extra part', '2026-03-01-01']
    ])('refuses %s', (_, date) => {
        expect(issuesOf({ from: date, to: '2026-12-31' })).toEqual([{ path: ['from'], message: INVALID_DATE }]);
        expect(issuesOf({ from: '2026-01-01', to: date })).toEqual([{ path: ['to'], message: INVALID_DATE }]);
    });

    it('refuses an end before the start, under the end', () => {
        expect(issuesOf({ from: '2026-03-02', to: '2026-03-01' })).toEqual([{ path: ['to'], message: TO_BEFORE_FROM }]);
    });
});

describe('statisticsRequestSchema', () => {
    it('accepts a preset or a custom range', () => {
        expect(statisticsRequestSchema.parse({ vehicleId: VEHICLE_ID, range: RangePreset.ALL_TIME })).toEqual({
            vehicleId: VEHICLE_ID,
            range: RangePreset.ALL_TIME
        });
        expect(statisticsRequestSchema.parse({ vehicleId: VEHICLE_ID, range: { from: '2026-01-01', to: '2026-01-31' } })).toEqual({
            vehicleId: VEHICLE_ID,
            range: { from: '2026-01-01', to: '2026-01-31' }
        });
    });

    it.each([
        ['an unknown preset', 'NEXT_YEAR'],
        ['an invalid custom range', { from: '2026-02-30', to: '2026-03-01' }],
        ['no range', undefined]
    ])('refuses %s', (_, range) => {
        expect(statisticsRequestSchema.safeParse({ vehicleId: VEHICLE_ID, range }).success).toBe(false);
    });

    it('refuses a malformed Vehicle id', () => {
        expect(statisticsRequestSchema.safeParse({ vehicleId: 'not-a-uuid', range: RangePreset.ALL_TIME }).success).toBe(false);
    });
});

describe('searchRange', () => {
    it('reads a preset or a custom range from the URL', () => {
        expect(searchRange({ range: RangePreset.THIS_YEAR })).toBe(RangePreset.THIS_YEAR);
        expect(searchRange({ range: 'CUSTOM', from: '2026-01-01', to: '2026-02-28' })).toEqual({ from: '2026-01-01', to: '2026-02-28' });
    });

    it.each([
        ['no range', {}],
        ['a custom range without dates', { range: 'CUSTOM' as const }],
        ['a custom range with an impossible date', { range: 'CUSTOM' as const, from: '2026-02-30', to: '2026-03-01' }],
        ['a custom range that ends before it starts', { range: 'CUSTOM' as const, from: '2026-03-02', to: '2026-03-01' }]
    ])('falls back to the last 12 months for %s', (_, search) => {
        expect(searchRange(search)).toBe(RangePreset.LAST_12_MONTHS);
    });
});

describe('statisticsSearchSchema', () => {
    it('drops a malformed range or Vehicle id', () => {
        expect(statisticsSearchSchema.parse({ vehicleId: 'x', range: 'NEXT_YEAR', from: 5 })).toEqual({
            vehicleId: undefined,
            range: undefined,
            from: undefined,
            to: undefined
        });
    });
});
