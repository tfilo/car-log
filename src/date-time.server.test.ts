import { describe, expect, it } from 'vitest';
import { fromDbDate, fromDbDateTime, isReached, toDbDate, toDbDateTime } from './date-time.server';

describe('toDbDateTime', () => {
    it('round-trips a wall-clock date and time unchanged', () => {
        expect(fromDbDateTime(toDbDateTime('2026-02-28T23:59:59'))).toBe('2026-02-28T23:59:59');
        expect(fromDbDateTime(toDbDateTime('2028-02-29T00:00:00'))).toBe('2028-02-29T00:00:00');
    });

    it.each([
        '2026-02-30T10:00:00',
        '2027-02-29T10:00:00',
        '2026-13-01T10:00:00',
        '2026-01-01T25:00:00',
        '2026-01-01T10:61:00',
        '2026-01-01T10:00:60'
    ])('rejects the impossible value %s', (value) => {
        expect(() => toDbDateTime(value)).toThrow(`Expected a valid date and time as YYYY-MM-DDTHH:mm:ss, got "${value}"`);
    });

    it.each(['2026-01-01', '2026-01-01 10:00:00', '2026-01-01T10:00:00Z', '2026-01-01T10:00:00.000'])(
        'rejects the malformed value %s',
        (value) => {
            expect(() => toDbDateTime(value)).toThrow('Expected a valid date and time');
        }
    );
});

describe('isReached', () => {
    it('is reached at the moment itself and after it, not one second before', () => {
        const deadline = toDbDateTime('2026-12-09T10:00:00');

        expect(isReached(deadline, '2026-12-09T09:59:59')).toBe(false);
        expect(isReached(deadline, '2026-12-09T10:00:00')).toBe(true);
        expect(isReached(deadline, '2027-01-01T00:00:00')).toBe(true);
    });
});

describe('toDbDate', () => {
    it('round-trips a calendar date unchanged', () => {
        expect(fromDbDate(toDbDate('2026-02-28'))).toBe('2026-02-28');
        expect(fromDbDate(toDbDate('2028-02-29'))).toBe('2028-02-29');
        expect(fromDbDate(toDbDate('1900-01-01'))).toBe('1900-01-01');
    });

    it.each(['2026-02-30', '2027-02-29', '2026-13-01', '2026-00-10', '2026-01-32', '2026-01-00', '1899-12-31', '2101-01-01'])(
        'rejects the impossible value %s',
        (value) => {
            expect(() => toDbDate(value)).toThrow(`Expected a valid date as YYYY-MM-DD, got "${value}"`);
        }
    );

    it.each(['2026-01-01T00:00:00', '2026-1-1', '01.01.2026', '2026-01-01Z', '20260101', '', 'UNKNOWN'])(
        'rejects the malformed value %s',
        (value) => {
            expect(() => toDbDate(value)).toThrow('Expected a valid date as YYYY-MM-DD');
        }
    );
});
