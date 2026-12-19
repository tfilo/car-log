import { runAction, type UNEXPECTED } from '../run-action';
import { selectVehicle, type VehicleSelection } from './vehicle-selection';
import type { VehiclesErrorCode } from './vehicles.errors';
import { listVehiclesFn } from './vehicles.functions';
import type { VehicleListItem } from './vehicles.server';

/** The four outcomes for a page that shows one Vehicle: the three of `VehicleSelection`, or the Vehicles failed to load. */
export type LoadedVehicleSelection = VehicleSelection<VehicleListItem> | { kind: 'failed'; error: VehiclesErrorCode | typeof UNEXPECTED };

/**
 * Loads the User's Vehicles for a page that shows one of them at a time, whose URL names it as `vehicleId`, and chooses
 * the one to show (see `selectVehicle`). On `move` the page redirects, so its URL always names the Vehicle shown.
 */
export async function loadSelectedVehicle(vehicleId: string | undefined): Promise<LoadedVehicleSelection> {
    const result = await runAction(() => listVehiclesFn());
    return result.ok ? selectVehicle(result.value, vehicleId) : { kind: 'failed', error: result.error };
}
