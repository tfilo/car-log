// ADR-0001: a date and time is a wall-clock string `YYYY-MM-DDTHH:mm:ss`, stored in a `timestamp(0) without time zone` column.
// Prisma only accepts and returns a JS `Date` for such a column, and it carries the value as if it were UTC.
// These two functions are the only place a `Date` appears: UTC is used purely as a neutral carrier,
// so the process, browser and database time zones never shift the value.

const WALL_CLOCK_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

/** Converts a wall-clock date and time to the value Prisma writes to a `timestamp(0)` column. */
export function toDbDateTime(value: string): Date {
    const date = new Date(`${value}Z`);
    // `Date` rolls impossible values over (2026-02-30 becomes 2026-03-02), so the value must survive a round trip.
    if (!WALL_CLOCK_DATE_TIME.test(value) || Number.isNaN(date.getTime()) || fromDbDateTime(date) !== value) {
        throw new Error(`Expected a valid date and time as YYYY-MM-DDTHH:mm:ss, got "${value}"`);
    }
    return date;
}

/** Converts a value Prisma read from a `timestamp(0)` column back to a wall-clock date and time. */
export function fromDbDateTime(value: Date): string {
    return value.toISOString().slice(0, 19);
}

export const typeBreakage: number = 'not a number';
