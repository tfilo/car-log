// How pages show records: numbers the sk-SK way, and dates and times read straight from the wall-clock string, never
// through a `Date` (ADR-0001). Shared by Tankovanie and Výdavky; what only Refuelings show is in refuelings-format.ts.
import { isCalendarDate, isWallClockDateTime } from './calendar-date';

/**
 * A wall-clock date and time `YYYY-MM-DDTHH:mm:ss` as `1.3.2026 14:05`, or as `1.3.2026 14:05:30` when the seconds are
 * not 0: records are ordered to the second, so two in the same minute must be told apart.
 */
export function formatDateTime(value: string): string {
    if (!isWallClockDateTime(value)) {
        throw new Error(`Expected a date and time as YYYY-MM-DDTHH:mm:ss, got "${value}"`);
    }
    const [date, time] = value.split('T');
    const [year, month, day] = date.split('-');
    return `${Number(day)}.${Number(month)}.${year} ${time.endsWith(':00') ? time.slice(0, 5) : time}`;
}

/** A calendar date `YYYY-MM-DD` as `1.3.2026`. */
export function formatDate(value: string): string {
    if (!isCalendarDate(value)) {
        throw new Error(`Expected a date as YYYY-MM-DD, got "${value}"`);
    }
    const [year, month, day] = value.split('-');
    return `${Number(day)}.${Number(month)}.${year}`;
}

/** The no-break space that keeps a number and its unit on one line. */
export const NBSP = ' ';

const wholeNumber = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 });
const euros = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });

// The stored decimals have at most 8 digits before the dot and 3 after it, which a JS number holds exactly enough to show.

/** A whole number of km, such as `50 120`, without the unit. */
export function formatKm(odometer: number): string {
    return wholeNumber.format(odometer);
}

/** An Odometer reading, such as `50 120 km`. */
export function formatOdometer(odometer: number): string {
    return `${formatKm(odometer)}${NBSP}km`;
}

/** A cost in EUR, such as `65,20 €`. */
export function formatCost(cost: string): string {
    return euros.format(Number(cost));
}

/** A stored decimal such as `40.500` as the User types it into the form: `40,5`. */
export function toTypedDecimal(value: string): string {
    return value
        .replace(/(\.\d*?)0+$/, '$1')
        .replace(/\.$/, '')
        .replace('.', ',');
}
