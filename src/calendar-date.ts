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

// Calendar arithmetic on wall-clock date and time strings, without a `Date` (ADR-0001). The time of day is kept as it is.

function splitDateTime(value: string): { year: number; month: number; day: number; time: string } {
    if (!isWallClockDateTime(value)) {
        throw new Error(`Expected a date and time as YYYY-MM-DDTHH:mm:ss, got "${value}"`);
    }
    const [date, time] = value.split('T');
    const [year, month, day] = date.split('-').map(Number);
    return { year, month, day, time };
}

function joinDateTime(year: number, month: number, day: number, time: string): string {
    const pad = (part: number, length: number) => String(part).padStart(length, '0');
    return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}T${time}`;
}

/** The wall-clock date and time `months` later, on the last day of the month when it is shorter: 31.1. + 1 month is 28.2. */
export function addMonths(value: string, months: number): string {
    const { year, month, day, time } = splitDateTime(value);
    const monthIndex = year * 12 + (month - 1) + months;
    const newYear = Math.floor(monthIndex / 12);
    const newMonth = (monthIndex % 12) + 1;
    return joinDateTime(newYear, newMonth, Math.min(day, daysInMonth(newYear, newMonth)), time);
}

/** Days since 1.1.1970 of a date in the proleptic Gregorian calendar (Howard Hinnant's `days_from_civil`). */
function dayNumber(year: number, month: number, day: number): number {
    const y = month <= 2 ? year - 1 : year;
    const era = Math.floor(y / 400);
    const yearOfEra = y - era * 400;
    const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
    const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
    return era * 146097 + dayOfEra - 719468;
}

/** The date of a day number from `dayNumber` (Howard Hinnant's `civil_from_days`). */
function fromDayNumber(days: number): { year: number; month: number; day: number } {
    const z = days + 719468;
    const era = Math.floor(z / 146097);
    const dayOfEra = z - era * 146097;
    const yearOfEra = Math.floor(
        (dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365
    );
    const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
    const monthPart = Math.floor((5 * dayOfYear + 2) / 153);
    const day = dayOfYear - Math.floor((153 * monthPart + 2) / 5) + 1;
    const month = monthPart < 10 ? monthPart + 3 : monthPart - 9;
    return { year: yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

/** The wall-clock date and time `days` later, or earlier when `days` is negative. Daylight saving is ignored (ADR-0001). */
export function addDays(value: string, days: number): string {
    const { year, month, day, time } = splitDateTime(value);
    const date = fromDayNumber(dayNumber(year, month, day) + days);
    return joinDateTime(date.year, date.month, date.day, time);
}

/** How many calendar days `to` falls after `from`, negative when before; the time of day is ignored (ADR-0001). */
export function daysBetween(from: string, to: string): number {
    const start = splitDateTime(from);
    const end = splitDateTime(to);
    return dayNumber(end.year, end.month, end.day) - dayNumber(start.year, start.month, start.day);
}

/** Hours or minutes brought back below `size` (24 or 60), as two digits, and how many whole `size`s to carry; negative when before. */
function wrapTimePart(total: number, size: number): { part: string; carry: number } {
    const carry = Math.floor(total / size);
    return { part: String(total - carry * size).padStart(2, '0'), carry };
}

/** The wall-clock date and time `minutes` later, or earlier when `minutes` is negative. Daylight saving is ignored (ADR-0001). */
export function addMinutes(value: string, minutes: number): string {
    const { year, month, day, time } = splitDateTime(value);
    const { part, carry } = wrapTimePart(Number(time.slice(3, 5)) + minutes, 60);
    return addHours(joinDateTime(year, month, day, `${time.slice(0, 3)}${part}${time.slice(5)}`), carry);
}

/** The wall-clock date and time `hours` later, or earlier when `hours` is negative. Daylight saving is ignored (ADR-0001). */
export function addHours(value: string, hours: number): string {
    const { year, month, day, time } = splitDateTime(value);
    const { part, carry } = wrapTimePart(Number(time.slice(0, 2)) + hours, 24);
    return addDays(joinDateTime(year, month, day, `${part}${time.slice(2)}`), carry);
}
