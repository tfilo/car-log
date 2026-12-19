import { runAction } from '../run-action';
import { selectVehicle } from './vehicle-selection';
import { listVehiclesFn } from './vehicles.functions';

/**
 * Loads the User's Vehicles for a page that shows one of them at a time, whose URL names it as `vehicleId`, and chooses
 * the one to show (see `selectVehicle`), or `failed` when the Vehicles could not be loaded. On `move` the page redirects,
 * so its URL always names the Vehicle shown.
 */
export async function loadSelectedVehicle(vehicleId: string | undefined) {
    const result = await runAction(() => listVehiclesFn());
    return result.ok ? selectVehicle(result.value, vehicleId) : ({ kind: 'failed', error: result.error } as const);
}
