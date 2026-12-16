// Validation shared by the Štatistiky page (browser) and the statistics server function.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { translated } from '../auth/auth.schema';
import { isCalendarDate } from '../calendar-date';
import { vehicleIdSchema } from '../vehicles/vehicles.schema';
import { RangePreset } from './statistics-range';

/** A calendar date `YYYY-MM-DD`, as the `date` mode of `DateTimeInput` stores it (ADR-0001). */
const dateSchema = z
    .string({ error: translated('validation.required') })
    .min(1, { error: translated('validation.required'), abort: true })
    .refine(isCalendarDate, { error: translated('validation.statistics.date.invalid') });

/** A custom range of Štatistiky: two calendar dates, both included, the first on or before the second. */
export const customRangeSchema = z
    .object({ from: dateSchema, to: dateSchema })
    // Two dates only: an invalid one already has its own message.
    .refine(({ from, to }) => !isCalendarDate(from) || !isCalendarDate(to) || from <= to, {
        path: ['to'],
        error: translated('validation.statistics.to.beforeFrom')
    });

/** The custom range as the form holds it. */
export type CustomRangeValues = z.input<typeof customRangeSchema>;

/** The range Štatistiky shows: a preset, turned into dates at the server's `now`, or a custom range. */
export const statisticsRangeSchema = z.union([z.enum(RangePreset), customRangeSchema]);

export type StatisticsRange = z.output<typeof statisticsRangeSchema>;

/** The statistics of one of the User's Vehicles over a range. */
export const statisticsRequestSchema = vehicleIdSchema.extend({ range: statisticsRangeSchema });

/** The range choice of a custom range, besides the presets. */
export const CUSTOM_RANGE = 'CUSTOM';

/** The range the page shows when its URL names none: the last 12 months, as Nástenka shows the Cost per 100 km. */
export const DEFAULT_RANGE = RangePreset.LAST_12_MONTHS;

/**
 * The URL of Štatistiky: the selected Vehicle, shared with Tankovanie and Výdavky, and the range, so a bookmark keeps
 * both. A malformed value is dropped; the page then shows the default range.
 */
export const statisticsSearchSchema = z.object({
    vehicleId: z.uuid().optional().catch(undefined),
    range: z
        .enum({ ...RangePreset, CUSTOM: CUSTOM_RANGE })
        .optional()
        .catch(undefined),
    from: z.string().optional().catch(undefined),
    to: z.string().optional().catch(undefined)
});

export type StatisticsSearch = z.output<typeof statisticsSearchSchema>;

/** The range a page URL asks for, or the default range when it names none, or a custom range that is not one. */
export function searchRange({ range, from, to }: StatisticsSearch): StatisticsRange {
    if (range === CUSTOM_RANGE) {
        const custom = customRangeSchema.safeParse({ from, to });
        return custom.success ? custom.data : DEFAULT_RANGE;
    }
    return range ?? DEFAULT_RANGE;
}
