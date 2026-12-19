// The odometer history of a Vehicle: every record that has an Odometer reading. A later record never has a lower reading
// (see odometer-rule.ts). It holds all of the Vehicle's Refuelings and those of its Expenses that have a reading, so each
// kind is checked against the other. Expenses without a reading are left out. The km driven for the Cost per 100 km run
// between Refuelings only (see `costPer100Km`).
import { fromDbDateTime } from '../date-time.server';
import type { Prisma } from '../generated/prisma/client';
import { OdometerRecordKind, type OdometerRecord } from './odometer-record';

/** A record of the Vehicle's history that is being edited, so it is not compared with itself. */
export type ExcludedRecord = { kind: OdometerRecordKind; id: string };

/** Leaves out the excluded record when it is of this kind. */
function whereNotExcluded(kind: OdometerRecordKind, exclude: ExcludedRecord | null): { id?: { not: string } } {
    return exclude?.kind === kind ? { id: { not: exclude.id } } : {};
}

/**
 * Every record of the Vehicle's odometer history, apart from the excluded one, in no particular order: what a new or
 * edited reading is checked against (`findOdometerConflict`).
 *
 * Read it in the transaction that writes the record, after locking the Vehicle (`lockOwnVehicleOrThrow`): the lock is
 * what stops two records written at once from breaking the order together. Deleting a record cannot break it, so deletes
 * are not checked.
 */
export async function loadOdometerHistory(
    tx: Prisma.TransactionClient,
    vehicleId: string,
    exclude: ExcludedRecord | null
): Promise<OdometerRecord[]> {
    const select = { dateTime: true, odometer: true } as const;
    const [refuelings, expenses] = await Promise.all([
        tx.refueling.findMany({ where: { vehicleId, ...whereNotExcluded(OdometerRecordKind.REFUELING, exclude) }, select }),
        tx.expense.findMany({
            where: { vehicleId, odometer: { not: null }, ...whereNotExcluded(OdometerRecordKind.EXPENSE, exclude) },
            select
        })
    ]);
    return [
        ...refuelings.map(({ dateTime, odometer }) => ({
            kind: OdometerRecordKind.REFUELING,
            dateTime: fromDbDateTime(dateTime),
            odometer
        })),
        ...expenses.flatMap(({ dateTime, odometer }) =>
            odometer === null ? [] : [{ kind: OdometerRecordKind.EXPENSE, dateTime: fromDbDateTime(dateTime), odometer }]
        )
    ];
}

/**
 * The Vehicle's current odometer: the highest reading of any kind, Refueling or Expense, or null when it has none. In a
 * consistent history it is also the latest reading.
 */
export async function currentOdometer(client: Prisma.TransactionClient, vehicleId: string): Promise<number | null> {
    const [refueling, expense] = await Promise.all([
        client.refueling.aggregate({ where: { vehicleId }, _max: { odometer: true } }),
        client.expense.aggregate({ where: { vehicleId }, _max: { odometer: true } })
    ]);
    const readings = [refueling._max.odometer, expense._max.odometer].filter((reading) => reading !== null);
    return readings.length > 0 ? Math.max(...readings) : null;
}
