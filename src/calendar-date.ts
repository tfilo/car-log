// A calendar date without a time, as the `date` mode of `DateTimeInput` stores it: `YYYY-MM-DD` (ADR-0001).
// Checked as text, so the browser and the server agree without a `Date` and its time zone.

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The years `DateTimeInput` lets the User pick. */
const FIRST_YEAR = 1900;
const LAST_YEAR = 2100;

function daysInMonth(year: number, month: number): number {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

/** Whether `value` is a real date `YYYY-MM-DD` between 1900 and 2100, so not February 30 or month 13. */
export function isCalendarDate(value: string): boolean {
    const match = CALENDAR_DATE.exec(value);
    if (!match) {
        return false;
    }
    const [year, month, day] = match.slice(1).map(Number);
    return year >= FIRST_YEAR && year <= LAST_YEAR && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

const WALL_CLOCK_DATE_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})$/;

/**
 * Whether `value` is a real wall-clock date and time `YYYY-MM-DDTHH:mm:ss`, as the `dateTime` mode of `DateTimeInput`
 * stores it: a calendar date as `isCalendarDate` checks it, and a time from 00:00:00 to 23:59:59 (ADR-0001).
 */
export function isWallClockDateTime(value: string): boolean {
    const match = WALL_CLOCK_DATE_TIME.exec(value);
    if (!match) {
        return false;
    }
    const [hours, minutes, seconds] = match.slice(2).map(Number);
    return isCalendarDate(match[1]) && hours <= 23 && minutes <= 59 && seconds <= 59;
}
