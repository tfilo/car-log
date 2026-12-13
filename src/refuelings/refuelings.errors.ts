import type { OdometerRecord } from '../odometer/odometer-history.server';

/** Why an operation on Refuelings was refused. Each code has a Slovak message under `refuelings.errors` in the translations. */
export const RefuelingsErrorCode = {
    /** The request has no session of an Active User. */
    UNAUTHENTICATED: 'UNAUTHENTICATED',
    /** No Vehicle with that id belongs to the User: it was deleted, or it is someone else's. */
    VEHICLE_NOT_FOUND: 'VEHICLE_NOT_FOUND',
    /** No Refueling with that id belongs to one of the User's Vehicles: it was deleted, or it is someone else's. */
    REFUELING_NOT_FOUND: 'REFUELING_NOT_FOUND',
    /** The Fuel is not one of the Vehicle's Fuels. */
    FUEL_NOT_ON_VEHICLE: 'FUEL_NOT_ON_VEHICLE',
    /** The Vehicle already has a Refueling of that Fuel at that date and time. */
    DUPLICATE: 'DUPLICATE',
    /** The Odometer reading is lower than an earlier record's; the error's `conflict` names that record. */
    ODOMETER_TOO_LOW: 'ODOMETER_TOO_LOW',
    /** The Odometer reading is higher than a later record's; the error's `conflict` names that record. */
    ODOMETER_TOO_HIGH: 'ODOMETER_TOO_HIGH'
} as const;

export type RefuelingsErrorCode = (typeof RefuelingsErrorCode)[keyof typeof RefuelingsErrorCode];

/** A typed domain error thrown by the Refueling services. An odometer refusal names the record it conflicts with. */
export class RefuelingsError extends Error {
    readonly code: RefuelingsErrorCode;
    readonly conflict: OdometerRecord | undefined;

    constructor(code: RefuelingsErrorCode, conflict?: OdometerRecord) {
        super(code);
        this.name = 'RefuelingsError';
        this.code = code;
        this.conflict = conflict;
    }
}

export function isRefuelingsError(error: unknown): error is RefuelingsError {
    return error instanceof RefuelingsError;
}
