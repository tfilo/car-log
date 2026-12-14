import { runAction } from '../run-action';
import { listVehiclesFn } from './vehicles.functions';

/**
 * Loads the User's Vehicles for a page that shows one of them at a time, whose URL names it as `vehicleId`. `redirectTo`
 * is the User's first Vehicle when the URL names none of theirs (no id, or one that is gone or someone else's), for the
 * page to move to, so its URL always names the Vehicle shown; otherwise null.
 */
export async function loadSelectableVehicles(vehicleId: string | undefined) {
    const result = await runAction(() => listVehiclesFn());
    const first = result.ok ? result.value.at(0) : undefined;
    const redirectTo = result.ok && first && !result.value.some(({ id }) => id === vehicleId) ? first.id : null;
    return { result, redirectTo };
}
