import type { UNEXPECTED } from '../run-action';
import type { VehiclesErrorCode } from './vehicles.errors';

/** The translation key of a refused or failed action on Vehicles. */
export function vehiclesErrorKey(error: VehiclesErrorCode | typeof UNEXPECTED): string {
    return `vehicles.errors.${error}`;
}
