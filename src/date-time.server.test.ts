import { describe, expect, it } from 'vitest';
import { fromDbDateTime, toDbDateTime } from './date-time.server';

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
