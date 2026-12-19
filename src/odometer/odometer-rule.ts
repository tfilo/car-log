// The rule of an odometer history, written once for the forms and for Import: a reading must be at least the highest
// reading made at or before its date and time, and at most the lowest made at or after it. A record at the same date and
// time counts as both, so it must have the same reading. A pure function of the records: no database, no translations.
// Dates and times are wall-clock strings in one fixed format (ADR-0001), so they compare correctly as text.
import type { OdometerRecord } from './odometer-record';

/**
 * Why a reading does not fit the history: it is lower than an earlier record (`TOO_LOW`, the reading must be at least
 * the record's) or higher than a later one (`TOO_HIGH`, it must be at most the record's).
 */
export type OdometerConflict<R extends OdometerRecord = OdometerRecord> = { bound: 'TOO_LOW' | 'TOO_HIGH'; record: R };

/**
 * The rule itself. `floor` is the record with the highest reading at or before the reading's date and time, `ceiling`
 * the one with the lowest at or after it; either is undefined when there is none. `TOO_LOW` is checked first.
 */
function conflictOf<R extends OdometerRecord>(odometer: number, floor: R | undefined, ceiling: R | undefined): OdometerConflict<R> | null {
    if (floor && floor.odometer > odometer) {
        return { bound: 'TOO_LOW', record: floor };
    }
    if (ceiling && ceiling.odometer < odometer) {
        return { bound: 'TOO_HIGH', record: ceiling };
    }
    return null;
}

function compareText(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Orders records by reading, then by date and time, then by kind, so that the choice among records never depends on the
 * order they come in.
 */
function byReadingThenTime(a: OdometerRecord, b: OdometerRecord): number {
    return a.odometer - b.odometer || compareText(a.dateTime, b.dateTime) || compareText(a.kind, b.kind);
}

/**
 * Checks one reading made at a date and time against the other records of the history: what a form saves. Returns the
 * conflict, or null when the reading fits. Among several conflicting records, `TOO_LOW` names the one with the highest
 * reading and `TOO_HIGH` the one with the lowest; among equal readings, the one nearest in time. The result does not
 * depend on the order of `records`.
 */
export function findOdometerConflict(
    reading: { dateTime: string; odometer: number },
    records: readonly OdometerRecord[]
): OdometerConflict | null {
    let floor: OdometerRecord | undefined;
    let ceiling: OdometerRecord | undefined;
    for (const record of records) {
        if (record.dateTime <= reading.dateTime && (!floor || byReadingThenTime(record, floor) > 0)) {
            floor = record;
        }
        if (record.dateTime >= reading.dateTime && (!ceiling || byReadingThenTime(record, ceiling) < 0)) {
            ceiling = record;
        }
    }
    return conflictOf(reading.odometer, floor, ceiling);
}

/** A record of a list that breaks the order of the history, and its conflict. */
export type OdometerListConflict<R extends OdometerRecord> = { record: R; conflict: OdometerConflict<R> };

/**
 * Every record of a list that breaks the order of the history: what Import checks. The list is sorted by date and time,
 * then reading, keeping the given order among ties, and of a conflicting pair only the later record is blamed. Each
 * record is checked against those before it: `TOO_LOW` names the highest reading so far (among equal readings, the last
 * one), and `TOO_HIGH` the lowest reading at the same date and time (among equal readings, also the last one). Returns the
 * records in sorted order, as the caller gave them, so it can tell where each one came from.
 *
 * One sort and one pass, so it stays fast on the largest Import file.
 */
export function odometerListConflicts<R extends OdometerRecord>(records: readonly R[]): OdometerListConflict<R>[] {
    const sorted = [...records].sort((a, b) => compareText(a.dateTime, b.dateTime) || a.odometer - b.odometer);
    const conflicts: OdometerListConflict<R>[] = [];
    let highest: R | undefined;
    let lowestAtSameTime: R | undefined;
    for (const record of sorted) {
        if (lowestAtSameTime?.dateTime !== record.dateTime) {
            lowestAtSameTime = undefined;
        }
        // Earlier records all have a date and time at or before this one's, and only those at the same date and time can
        // be after it too; sorted by reading, the first of them have the lowest.
        const conflict = conflictOf(record.odometer, highest, lowestAtSameTime);
        if (conflict) {
            conflicts.push({ record, conflict });
        }
        if (!highest || record.odometer >= highest.odometer) {
            highest = record;
        }
        if (!lowestAtSameTime || record.odometer === lowestAtSameTime.odometer) {
            lowestAtSameTime = record;
        }
    }
    return conflicts;
}
