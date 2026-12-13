// What the browser and the server share about an odometer history: the kinds of record in it, and how a refusal names
// the record a reading conflicts with. The history itself is checked in odometer-history.server.ts.

/** The kinds of record in an odometer history. Expenses with a reading join as another kind. */
export const OdometerRecordKind = {
    REFUELING: 'REFUELING'
} as const;

export type OdometerRecordKind = (typeof OdometerRecordKind)[keyof typeof OdometerRecordKind];

/** A record in the history, as an odometer conflict names it: what it is, when it was made, and its reading. */
export type OdometerRecord = { kind: OdometerRecordKind; dateTime: string; odometer: number };
