import type { SessionUser } from '../src/auth/auth.types';
import { Fuel } from '../src/generated/prisma/client';
import type { VehicleInput } from '../src/vehicles/vehicles.schema';
import { createVehicle } from '../src/vehicles/vehicles.server';

/**
 * Creates a Vehicle of `owner` with the app's own `createVehicle`, at `now`, the test's own current time (a wall-clock
 * string, ADR 0001). By default a Škoda Octavia with petrol only and every optional detail empty. Returns its id.
 */
export async function createTestVehicle(owner: SessionUser, now: string, overrides: Partial<VehicleInput> = {}): Promise<string> {
    const { id } = await createVehicle(
        owner,
        {
            manufacturer: 'Škoda',
            model: 'Octavia',
            fuels: [Fuel.PETROL],
            firstRegistration: null,
            licensePlate: null,
            vin: null,
            colour: null,
            ...overrides
        },
        now
    );
    return id;
}
