// Server functions for the Vozidlá pages. Each one resolves the session, validates its input with the shared schema,
// calls the vehicle services with the current wall-clock time, and turns a refused operation into an error code that
// the page translates. Their bodies run only on the server.
import { createServerFn } from '@tanstack/react-start';
import { toResult, type ActionResult } from '../action-result';
import type { SessionUser } from '../auth/auth.types';
import { readSessionUser } from '../auth/session-cookie.server';
import { wallClockNow } from '../date-time.server';
import { VehiclesError, VehiclesErrorCode, isVehiclesError } from './vehicles.errors';
import { vehicleIdSchema, vehicleSchema, vehicleUpdateSchema } from './vehicles.schema';
import {
    createVehicle,
    deleteVehicle,
    getVehicle,
    listVehicles,
    removeVehiclePicture,
    setVehiclePicture,
    updateVehicle,
    type VehicleDetail,
    type VehicleListItem
} from './vehicles.server';

/** The outcome of an action on Vehicles: its value, or why it was refused. */
export type VehiclesResult<T> = ActionResult<T, VehiclesErrorCode>;

/** The logged-in User who owns the Vehicles. Without a session the request is refused. */
async function requireOwner(): Promise<SessionUser> {
    const user = await readSessionUser();
    if (!user) {
        throw new VehiclesError(VehiclesErrorCode.UNAUTHENTICATED);
    }
    return user;
}

export const listVehiclesFn = createServerFn({ method: 'GET' }).handler((): Promise<VehiclesResult<VehicleListItem[]>> =>
    toResult(isVehiclesError, async () => listVehicles(await requireOwner()))
);

export const getVehicleFn = createServerFn({ method: 'GET' })
    .validator(vehicleIdSchema)
    .handler(({ data }): Promise<VehiclesResult<VehicleDetail>> =>
        toResult(isVehiclesError, async () => getVehicle(await requireOwner(), data.vehicleId))
    );

export const createVehicleFn = createServerFn({ method: 'POST' })
    .validator(vehicleSchema)
    .handler(({ data }): Promise<VehiclesResult<{ id: string }>> =>
        toResult(isVehiclesError, async () => createVehicle(await requireOwner(), data, wallClockNow()))
    );

export const updateVehicleFn = createServerFn({ method: 'POST' })
    .validator(vehicleUpdateSchema)
    .handler(({ data: { vehicleId, ...input } }): Promise<VehiclesResult<void>> =>
        toResult(isVehiclesError, async () => updateVehicle(await requireOwner(), vehicleId, input, wallClockNow()))
    );

export const deleteVehicleFn = createServerFn({ method: 'POST' })
    .validator(vehicleIdSchema)
    .handler(({ data }): Promise<VehiclesResult<void>> =>
        toResult(isVehiclesError, async () => deleteVehicle(await requireOwner(), data.vehicleId))
    );

/**
 * The FormData of a picture upload: the Vehicle's id and the file. Its size and format are left to the vehicle services,
 * which refuse a wrong one with a code the page translates.
 */
function vehiclePictureUpload(data: unknown): { vehicleId: string; picture: File } {
    if (!(data instanceof FormData)) {
        throw new Error('Expected FormData');
    }
    const { vehicleId } = vehicleIdSchema.parse({ vehicleId: data.get('vehicleId') });
    const picture = data.get('picture');
    if (!(picture instanceof File)) {
        throw new Error('Expected a picture file');
    }
    return { vehicleId, picture };
}

export const uploadVehiclePictureFn = createServerFn({ method: 'POST' })
    .validator(vehiclePictureUpload)
    .handler(({ data }): Promise<VehiclesResult<void>> =>
        toResult(isVehiclesError, async () => {
            const owner = await requireOwner();
            await setVehiclePicture(owner, data.vehicleId, Buffer.from(await data.picture.arrayBuffer()), wallClockNow());
        })
    );

export const removeVehiclePictureFn = createServerFn({ method: 'POST' })
    .validator(vehicleIdSchema)
    .handler(({ data }): Promise<VehiclesResult<void>> =>
        toResult(isVehiclesError, async () => removeVehiclePicture(await requireOwner(), data.vehicleId, wallClockNow()))
    );
