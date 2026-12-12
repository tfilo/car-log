// ADR-0001: a date and time is a wall-clock string `YYYY-MM-DDTHH:mm:ss`, stored in a `timestamp(0) without time zone` column,
// and a date alone (such as a first registration) is a string `YYYY-MM-DD`, stored in a `date` column.
// Prisma only accepts and returns a JS `Date` for such a column, and it carries the value as if it were UTC.
// These conversion functions are the only place a `Date` appears: UTC is used purely as a neutral carrier,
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

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Converts a calendar date `YYYY-MM-DD` to the value Prisma writes to a `date` column. */
export function toDbDate(value: string): Date {
    const date = new Date(`${value}T00:00:00Z`);
    if (!CALENDAR_DATE.test(value) || Number.isNaN(date.getTime()) || fromDbDate(date) !== value) {
        throw new Error(`Expected a valid date as YYYY-MM-DD, got "${value}"`);
    }
    return date;
}

/** Converts a value Prisma read from a `date` column back to a calendar date `YYYY-MM-DD`. */
export function fromDbDate(value: Date): string {
    return value.toISOString().slice(0, 10);
}

const HOUR_MS = 60 * 60 * 1000;

/** Adds whole hours to a wall-clock date and time. Daylight saving is ignored (ADR-0001). */
export function addHours(value: string, hours: number): string {
    return fromDbDateTime(new Date(toDbDateTime(value).getTime() + hours * HOUR_MS));
}

/** Adds whole days to a wall-clock date and time. Daylight saving is ignored (ADR-0001). */
export function addDays(value: string, days: number): string {
    return addHours(value, days * 24);
}

/** The server's current local wall-clock date and time, the `now` that server functions pass to services. */
export function wallClockNow(): string {
    const date = new Date();
    const pad = (part: number) => String(part).padStart(2, '0');
    return (
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
        `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    );
}

/** Whether a moment read from a `timestamp(0)` column, such as an expiry, has been reached at the wall-clock `now`. */
export function isReached(moment: Date, now: string): boolean {
    // Wall-clock strings in one fixed format compare correctly as text.
    return fromDbDateTime(moment) <= now;
}
