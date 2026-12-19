/**
 * Which of the User's Vehicles a page that shows one at a time shows, given the `vehicleId` in its URL. Only `selected`
 * carries a Vehicle, so a page loads a Vehicle's data only once one is selected.
 */
export type VehicleSelection<V extends { id: string }> =
    /** The User has no Vehicles, whatever the URL names. */
    | { kind: 'noVehicles' }
    /** The URL names none of the User's Vehicles (no id, or one that is gone or someone else's): move to their first. */
    | { kind: 'move'; vehicleId: string }
    /** The URL names one of the User's Vehicles; `vehicles` is the whole list, for the Vehicle selector. */
    | { kind: 'selected'; vehicle: V; vehicles: V[] };

/** Chooses the selection from the User's Vehicles, in the order the server returns them, and the URL's `vehicleId`. */
export function selectVehicle<V extends { id: string }>(vehicles: V[], vehicleId: string | undefined): VehicleSelection<V> {
    const first = vehicles.at(0);
    if (first === undefined) {
        return { kind: 'noVehicles' };
    }
    const vehicle = vehicles.find(({ id }) => id === vehicleId);
    return vehicle === undefined ? { kind: 'move', vehicleId: first.id } : { kind: 'selected', vehicle, vehicles };
}
