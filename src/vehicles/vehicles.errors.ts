/** Why an operation on Vehicles was refused. Each code has a Slovak message under `vehicles.errors` in the translations. */
export const VehiclesErrorCode = {
    /** The request has no session of an Active User. */
    UNAUTHENTICATED: 'UNAUTHENTICATED',
    /** No Vehicle with that id belongs to the User: it was deleted, or it is someone else's. */
    VEHICLE_NOT_FOUND: 'VEHICLE_NOT_FOUND',
    /** A Fuel the change removes from the Vehicle is used by one of its Refuelings. */
    FUEL_IN_USE: 'FUEL_IN_USE'
} as const;

export type VehiclesErrorCode = (typeof VehiclesErrorCode)[keyof typeof VehiclesErrorCode];

/** A typed domain error thrown by the vehicle services. */
export class VehiclesError extends Error {
    readonly code: VehiclesErrorCode;

    constructor(code: VehiclesErrorCode) {
        super(code);
        this.name = 'VehiclesError';
        this.code = code;
    }
}

export function isVehiclesError(error: unknown): error is VehiclesError {
    return error instanceof VehiclesError;
}
