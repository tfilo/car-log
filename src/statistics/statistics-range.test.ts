import { describe, expect, it } from 'vitest';
import { RangePreset, presetRange } from './statistics-range';

const NOW = '2026-12-12T10:00:00';

describe('presetRange', () => {
    it.each([
        [RangePreset.LAST_30_DAYS, { from: '2026-11-13', to: '2026-12-12' }],
        [RangePreset.LAST_3_MONTHS, { from: '2026-09-13', to: '2026-12-12' }],
        [RangePreset.LAST_12_MONTHS, { from: '2025-12-13', to: '2026-12-12' }],
        [RangePreset.THIS_YEAR, { from: '2026-01-01', to: '2026-12-12' }],
        [RangePreset.LAST_YEAR, { from: '2025-01-01', to: '2025-12-31' }],
        [RangePreset.ALL_TIME, { from: null, to: null }]
    ])('turns %s into calendar dates ending on the day of now, both days included', (preset, range) => {
        expect(presetRange(preset, NOW)).toEqual(range);
    });

    it('counts months back to the last day of a shorter month', () => {
        // 31.5. − 3 months is 28.2., so the range starts the day after.
        expect(presetRange(RangePreset.LAST_3_MONTHS, '2026-05-31T08:00:00')).toEqual({ from: '2026-03-01', to: '2026-05-31' });
    });

    it('starts the last 30 days in the previous year in early January', () => {
        expect(presetRange(RangePreset.LAST_30_DAYS, '2027-01-05T08:00:00')).toEqual({ from: '2026-12-07', to: '2027-01-05' });
    });
});
