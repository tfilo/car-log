// The date ranges Štatistiky offers, as calendar dates up to the day of the wall-clock `now` (ADR-0001). Shared by the
// page (browser) and the statistics server function, which turns a preset into its dates at its own `now`.
import { addDays, addMonths } from '../calendar-date';
import type { DateRange } from '../refuelings/consumption';

/** The preset ranges of Štatistiky; a custom range has its own dates instead. */
export const RangePreset = {
    LAST_30_DAYS: 'LAST_30_DAYS',
    LAST_3_MONTHS: 'LAST_3_MONTHS',
    LAST_12_MONTHS: 'LAST_12_MONTHS',
    THIS_YEAR: 'THIS_YEAR',
    LAST_YEAR: 'LAST_YEAR',
    ALL_TIME: 'ALL_TIME'
} as const;

export type RangePreset = (typeof RangePreset)[keyof typeof RangePreset];

/** The `months` months up to the day of `now`, both ends included: 13.12.2025 to 12.12.2026 for 12 months on 12.12.2026. */
function lastMonths(now: string, months: number): DateRange {
    return { from: addDays(addMonths(now, -months), 1).slice(0, 10), to: now.slice(0, 10) };
}

/** The last 12 months up to the day of the wall-clock `now`, as Nástenka shows the Cost per 100 km. */
export function last12Months(now: string): DateRange {
    return lastMonths(now, 12);
}

/** The calendar dates of a preset range at the wall-clock `now`. */
export function presetRange(preset: RangePreset, now: string): DateRange {
    const today = now.slice(0, 10);
    const year = Number(now.slice(0, 4));
    switch (preset) {
        case RangePreset.LAST_30_DAYS:
            return { from: addDays(now, -29).slice(0, 10), to: today };
        case RangePreset.LAST_3_MONTHS:
            return lastMonths(now, 3);
        case RangePreset.LAST_12_MONTHS:
            return lastMonths(now, 12);
        case RangePreset.THIS_YEAR:
            return { from: `${year}-01-01`, to: today };
        case RangePreset.LAST_YEAR:
            return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
        case RangePreset.ALL_TIME:
            return { from: null, to: null };
    }
}
