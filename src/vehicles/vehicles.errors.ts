/** Why an operation on Vehicles was refused. Each code has a Slovak message under `vehicles.errors` in the translations. */
export const VehiclesErrorCode = {
    /** The request has no session of an Active User. */
    UNAUTHENTICATED: 'UNAUTHENTICATED',
    /** No Vehicle with that id belongs to the User: it was deleted, or it is someone else's. */
    VEHICLE_NOT_FOUND: 'VEHICLE_NOT_FOUND',
    /** A Fuel the change removes from the Vehicle is used by one of its Refuelings. */
    FUEL_IN_USE: 'FUEL_IN_USE',
    /** No picture with that id belongs to one of the User's Vehicles: it was replaced or removed, or it is someone else's. */
    PICTURE_NOT_FOUND: 'PICTURE_NOT_FOUND',
    /** The uploaded picture is larger than MAX_PICTURE_BYTES. */
    PICTURE_TOO_LARGE: 'PICTURE_TOO_LARGE',
    /** The uploaded picture has more pixels than MAX_PIXELS. */
    PICTURE_TOO_MANY_PIXELS: 'PICTURE_TOO_MANY_PIXELS',
    /** The upload is not a readable JPEG, PNG, WebP or HEIC picture. */
    PICTURE_UNSUPPORTED: 'PICTURE_UNSUPPORTED'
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
