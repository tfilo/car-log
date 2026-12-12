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
