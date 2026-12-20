// Fields that Refuelings and Expenses share, as the User types them into a form: costs, Odometer readings and dates
// and times. Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { isWallClockDateTime } from './calendar-date';
import { translated } from './validation';

/** Spaces (such as those between thousands) dropped and a decimal comma made a dot: `1 065,2` becomes `1065.2`. */
const normalisedNumber = (value: string) => value.replace(/\s/g, '').replace(',', '.');

/**
 * A number the User types, normalised as `normalisedNumber` does, so both `1 065,2` and `1065.2` are read as `1065.2`.
 * Anything that does not then match `pattern`, or is greater than `max`, is refused with one message.
 */
export const typedNumber = (pattern: RegExp, invalidKey: string, max = Infinity) =>
    z
        .string({ error: translated('validation.required') })
        .transform(normalisedNumber)
        .pipe(
            z
                .string()
                .min(1, { error: translated('validation.required'), abort: true })
                .regex(pattern, { error: translated(invalidKey), abort: true })
                .refine((value) => Number(value) <= max, { error: translated(invalidKey) })
        );

/** A cost in EUR: 0 or more and up to 99 999 999.99, with up to 2 decimals: `numeric(10,2)`. */
export const COST_PATTERN = /^\d{1,8}(\.\d{1,2})?$/;

/** A cost in EUR as `COST_PATTERN` allows it, up to `max`. Anything else is refused with the message at `invalidKey`. */
export const costSchema = (max: number, invalidKey: string) => typedNumber(COST_PATTERN, invalidKey, max);

/** The highest Odometer reading, in whole km. */
export const MAX_ODOMETER = 9_999_999;

const ODOMETER = /^\d{1,7}$/;

/** An Odometer reading in whole km, up to 9 999 999. */
export const odometerSchema = typedNumber(ODOMETER, 'validation.odometer.invalid').transform(Number);

/** An Odometer reading the User may leave empty, which gives null; otherwise as `odometerSchema`. */
export const optionalOdometerSchema = z
    .string({ error: translated('validation.odometer.invalid') })
    .transform(normalisedNumber)
    .pipe(z.string().refine((value) => value === '' || ODOMETER.test(value), { error: translated('validation.odometer.invalid') }))
    .transform((value) => (value === '' ? null : Number(value)));

/** A wall-clock date and time `YYYY-MM-DDTHH:mm:ss` (ADR-0001). */
export const dateTimeSchema = z
    .string({ error: translated('validation.required') })
    .min(1, { error: translated('validation.required'), abort: true })
    .refine(isWallClockDateTime, { error: translated('validation.dateTime.invalid') });
