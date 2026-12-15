// The Service status of a Category: where its Service interval stands, worked out from its Expenses, the Vehicle's
// current odometer and the wall-clock `now`. It is calculated whenever it is shown, never stored.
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
};

/** The Service status of a Category at `now`, or null when it has no Service interval. */
export function serviceStatus(interval: ServiceInterval, history: ServiceHistory, now: string): ServiceStatus | null {
    if (interval.km === null && interval.months === null) {
        return null;
    }
    // Without an Expense, or with only a distance part and no Expense with a reading to count it from, nothing is measured.
    if (history.latestDateTime === null || (interval.months === null && history.latestReading === null)) {
        return ServiceStatus.NEVER_RECORDED;
    }
    // Whichever part runs out first counts, so the worse of the two statuses wins.
    return worse(distanceStatus(interval.km, history), timeStatus(interval.months, history.latestDateTime, now));
}

/** What is left of each part of a Service interval: negative once it has run out, null for a part not measured. */
export type ServiceRemaining = { km: number | null; days: number | null };

/**
 * The km and the calendar days left until each part of the Service interval runs out, at `now`. A part is null when the
 * Category has no such part, no Expense to count it from, or, for the distance part, no Expense with a reading.
 */
export function serviceRemaining(interval: ServiceInterval, history: ServiceHistory, now: string): ServiceRemaining {
    const { latestDateTime, latestReading, currentOdometer } = history;
    return {
        km:
            interval.km === null || latestReading === null || currentOdometer === null
                ? null
                : latestReading + interval.km - currentOdometer,
        days: interval.months === null || latestDateTime === null ? null : daysBetween(now, addMonths(latestDateTime, interval.months))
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
 * The distance part: due once the Vehicle's current odometer reaches the latest reading in the Category plus the
 * interval. Without an interval, or without a reading to count from (when a time part still applies), it counts as OK.
 */
function distanceStatus(km: number | null, { latestReading, currentOdometer }: ServiceHistory): MeasuredStatus {
    if (km === null || latestReading === null || currentOdometer === null) {
        return ServiceStatus.OK;
    }
    const remaining = latestReading + km - currentOdometer;
    if (remaining <= 0) {
        return ServiceStatus.OVERDUE;
    }
    return remaining <= DUE_SOON_KM ? ServiceStatus.DUE_SOON : ServiceStatus.OK;
}

/**
 * The time part: due `months` after the date and time of the Category's latest Expense. Wall-clock strings of the same
 * format compare in time order, so no `Date` is needed (ADR-0001).
 */
function timeStatus(months: number | null, latestDateTime: string, now: string): MeasuredStatus {
    if (months === null) {
        return ServiceStatus.OK;
    }
    const due = addMonths(latestDateTime, months);
    if (now >= due) {
        return ServiceStatus.OVERDUE;
    }
    return now >= addDays(due, -DUE_SOON_DAYS) ? ServiceStatus.DUE_SOON : ServiceStatus.OK;
}
