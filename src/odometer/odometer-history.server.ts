// The odometer history of a Vehicle: every record that has an Odometer reading, ordered by date and time. A later record
// never has a lower reading. It holds all of the Vehicle's Refuelings and those of its Expenses that have a reading, so
// each kind is checked against the other. Expenses without a reading are left out. The km driven for the Cost per 100 km
// run between Refuelings only (see `costPer100Km`).
import { Prisma } from '../generated/prisma/client';
import { OdometerRecordKind, type OdometerRecord } from './odometer-record';

/**
 * Every record of the Vehicle's odometer history, as rows of `kind`, `id`, `dateTime` (wall-clock text, ADR-0001) and
 * `odometer`, apart from the excluded one.
 */
function historySql(vehicleId: string, exclude: ExcludedRecord | null): Prisma.Sql {
    return Prisma.sql`
        WITH history AS (
            SELECT ${OdometerRecordKind.REFUELING}::text AS kind, id, "dateTime", odometer FROM "Refueling" WHERE "vehicleId" = ${vehicleId}::uuid
            UNION ALL
            SELECT ${OdometerRecordKind.EXPENSE}::text AS kind, id, "dateTime", odometer FROM "Expense"
            WHERE "vehicleId" = ${vehicleId}::uuid AND odometer IS NOT NULL
        )
        SELECT kind, to_char("dateTime", 'YYYY-MM-DD"T"HH24:MI:SS') AS "dateTime", odometer FROM history
        WHERE NOT (kind = ${exclude?.kind ?? ''}::text AND id::text = ${exclude?.id ?? ''}::text)`;
}

/** Every record of the Vehicle's odometer history, oldest first. */
export async function odometerHistory(client: Prisma.TransactionClient, vehicleId: string): Promise<OdometerRecord[]> {
    return client.$queryRaw<OdometerRecord[]>`${historySql(vehicleId, null)} ORDER BY history."dateTime", odometer`;
}

/**
 * Why a reading does not fit the history: it is lower than an earlier record (`TOO_LOW`, the reading must be at least
 * the record's) or higher than a later one (`TOO_HIGH`, it must be at most the record's).
 */
export type OdometerConflict = { bound: 'TOO_LOW' | 'TOO_HIGH'; record: OdometerRecord };

/** A record of the Vehicle's history that is being edited, so it is not compared with itself. */
export type ExcludedRecord = { kind: OdometerRecordKind; id: string };

/**
 * Checks a reading made at a date and time against the Vehicle's odometer history: it must be at least the closest
 * earlier record's and at most the closest later record's. A record at the same date and time counts as both, so it
 * must have the same reading. Returns the conflict with the record that refuses it, or null when the reading fits.
 *
 * Run it in the transaction that writes the record, after locking the Vehicle (`lockOwnVehicle`), so two records
 * written at once cannot together break the order. Deleting a record cannot break it, so deletes are not checked.
 */
export async function findOdometerConflict(
    tx: Prisma.TransactionClient,
    vehicleId: string,
    reading: { dateTime: string; odometer: number },
    exclude: ExcludedRecord | null
): Promise<OdometerConflict | null> {
    // Dates and times travel as wall-clock strings both ways (ADR-0001), so no `Date` and no time zone is involved.
    const history = historySql(vehicleId, exclude);
    const dateTime = Prisma.sql`${reading.dateTime}::timestamp(0)`;

    // In a consistent history the highest earlier reading is the closest earlier record's, and the lowest later one the
    // closest later record's. Among equal readings, the record nearest in time is named.
    const [higherEarlier] = await tx.$queryRaw<OdometerRecord[]>`${history}
        AND "dateTime" <= ${dateTime} AND odometer > ${reading.odometer}
        ORDER BY odometer DESC, history."dateTime" DESC LIMIT 1`;
    if (higherEarlier) {
        return { bound: 'TOO_LOW', record: higherEarlier };
    }
    const [lowerLater] = await tx.$queryRaw<OdometerRecord[]>`${history}
        AND "dateTime" >= ${dateTime} AND odometer < ${reading.odometer}
        ORDER BY odometer ASC, history."dateTime" ASC LIMIT 1`;
    return lowerLater ? { bound: 'TOO_HIGH', record: lowerLater } : null;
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
