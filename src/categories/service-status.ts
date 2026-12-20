// The Service status of a Category: where its Service interval stands, worked out from its Expenses, the Vehicle's
// current odometer and First registration, and the wall-clock `now`. It is calculated whenever it is shown, never stored.
import { addDays, addMonths, daysBetween } from '../calendar-date';

/** Where a Category with a Service interval stands. Every status except OK means it needs attention. */
export const ServiceStatus = {
    OK: 'OK',
    DUE_SOON: 'DUE_SOON',
    OVERDUE: 'OVERDUE',
    NEVER_RECORDED: 'NEVER_RECORDED'
} as const;

export type ServiceStatus = (typeof ServiceStatus)[keyof typeof ServiceStatus];

/** How often a Category should be recorded again: a distance in km, a time in months, or both. Null means no such part. */
export type ServiceInterval = { km: number | null; months: number | null };

/** What the status is measured from. */
export type ServiceHistory = {
    /** The wall-clock date and time of the Category's latest Expense, or null when it has none. */
    latestDateTime: string | null;
    /** The Odometer reading of the Category's latest Expense that has one, or null when none has. */
    latestReading: number | null;
    /** The Vehicle's current odometer: its highest reading of any kind, or null when it has none. */
    currentOdometer: number | null;
    /** The Vehicle's First registration, a calendar date `YYYY-MM-DD`, or null when it is not known. */
    firstRegistration: string | null;
};

/** The reading the distance part counts from: that of the latest Expense with one, or 0 when none has. */
function distanceStart({ latestReading }: ServiceHistory): number {
    return latestReading ?? 0;
}

/**
 * The wall-clock date and time the time part counts from: that of the latest Expense, or, without one, the start of the
 * Vehicle's First registration day. Null when neither is known.
 */
function timeStart({ latestDateTime, firstRegistration }: ServiceHistory): string | null {
    return latestDateTime ?? (firstRegistration === null ? null : `${firstRegistration}T00:00:00`);
}

/** The Service status of a Category at `now`, or null when it has no Service interval. */
export function serviceStatus(interval: ServiceInterval, history: ServiceHistory, now: string): ServiceStatus | null {
    if (interval.km === null && interval.months === null) {
        return null;
    }
    const remaining = serviceRemaining(interval, history, now);
    // Nothing is measured when the Vehicle has no reading to measure the distance part to and nothing tells when the
    // time part starts.
    if (remaining.km === null && remaining.days === null) {
        return ServiceStatus.NEVER_RECORDED;
    }
    // Whichever part runs out first counts, so the worse of the two statuses wins.
    const start = timeStart(history);
    return worse(
        distanceStatus(remaining.km),
        interval.months === null || start === null ? ServiceStatus.OK : timeStatus(addMonths(start, interval.months), now)
    );
}

/** What is left of each part of a Service interval: negative once it has run out, null for a part not measured. */
export type ServiceRemaining = { km: number | null; days: number | null };

/**
 * The km and the calendar days left until each part of the Service interval runs out, at `now`. The distance part counts
 * from the latest Expense with a reading, or from 0 km without one; it is null without such a part or without any reading
 * of the Vehicle. The time part counts from the latest Expense, or from the First registration without one; it is null
 * without such a part or without either.
 */
export function serviceRemaining(interval: ServiceInterval, history: ServiceHistory, now: string): ServiceRemaining {
    const { currentOdometer } = history;
    const start = timeStart(history);
    return {
        km: interval.km === null || currentOdometer === null ? null : distanceStart(history) + interval.km - currentOdometer,
        days: interval.months === null || start === null ? null : daysBetween(now, addMonths(start, interval.months))
    };
}

/** How close the Vehicle may come to a due reading before the interval is Due soon. */
const DUE_SOON_KM = 1000;
/** How many days before its due date and time the interval is Due soon. */
const DUE_SOON_DAYS = 30;

type MeasuredStatus = typeof ServiceStatus.OK | typeof ServiceStatus.DUE_SOON | typeof ServiceStatus.OVERDUE;

const severity: Record<MeasuredStatus, number> = { OK: 0, DUE_SOON: 1, OVERDUE: 2 };

function worse(a: MeasuredStatus, b: MeasuredStatus): MeasuredStatus {
    return severity[a] >= severity[b] ? a : b;
}

/**
 * The distance part, from the km left until it runs out: due once the Vehicle's current odometer reaches the reading it
 * counts from plus the interval. When it is not measured (null) while the time part is, it counts as OK.
 */
function distanceStatus(remaining: number | null): MeasuredStatus {
    if (remaining === null) {
        return ServiceStatus.OK;
    }
    if (remaining <= 0) {
        return ServiceStatus.OVERDUE;
    }
    return remaining <= DUE_SOON_KM ? ServiceStatus.DUE_SOON : ServiceStatus.OK;
}

/**
 * The time part: due at `due`, the months of the interval after the date and time it counts from. Wall-clock strings of
 * the same format compare in time order, so no `Date` is needed (ADR-0001).
 */
function timeStatus(due: string, now: string): MeasuredStatus {
    if (now >= due) {
        return ServiceStatus.OVERDUE;
    }
    return now >= addDays(due, -DUE_SOON_DAYS) ? ServiceStatus.DUE_SOON : ServiceStatus.OK;
}
