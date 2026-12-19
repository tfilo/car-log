// Server functions for the Tankovanie page. Each one resolves the session, validates its input with the shared schema,
// calls the Refueling services with the current wall-clock time, and turns a refused operation into an error code
// that the page translates; an odometer refusal also names the record it conflicts with. Their bodies run only on the server.
import { createServerFn } from '@tanstack/react-start';
import { toResult, type ActionResult } from '../action-result';
import type { SessionUser } from '../auth/auth.types';
import { readSessionUser } from '../auth/session-cookie.server';
import { wallClockNow } from '../wall-clock';
import type { OdometerRecord } from '../odometer/odometer-record';
import { RefuelingsError, RefuelingsErrorCode, isRefuelingsError } from './refuelings.errors';
import { vehicleIdSchema } from '../vehicles/vehicles.schema';
import { createRefuelingSchema, listRefuelingsSchema, refuelingIdSchema, updateRefuelingSchema, type Location } from './refuelings.schema';
import {
    createRefueling,
    deleteRefueling,
    latestLocation,
    listRefuelings,
    updateRefueling,
    type RefuelingsPage
} from './refuelings.server';

/** The outcome of an action on Refuelings: its value, or why it was refused and, for an odometer refusal, the conflicting record. */
export type RefuelingsResult<T> = ActionResult<T, RefuelingsErrorCode, OdometerRecord>;

/** The logged-in User who owns the Vehicles. Without a session the request is refused. */
async function requireOwner(): Promise<SessionUser> {
    const user = await readSessionUser();
    if (!user) {
        throw new RefuelingsError(RefuelingsErrorCode.UNAUTHENTICATED);
    }
    return user;
}

/** Runs a Refueling service call, returning a refusal, and the record an odometer refusal names, as a result. */
function refuelingsResult<T>(action: () => Promise<T>): Promise<RefuelingsResult<T>> {
    return toResult(isRefuelingsError, action, (error) => error.conflict);
}

export const listRefuelingsFn = createServerFn({ method: 'GET' })
    .validator(listRefuelingsSchema)
    .handler(({ data }): Promise<RefuelingsResult<RefuelingsPage>> =>
        refuelingsResult(async () => listRefuelings(await requireOwner(), data))
    );

export const latestLocationFn = createServerFn({ method: 'GET' })
    .validator(vehicleIdSchema)
    .handler(({ data }): Promise<RefuelingsResult<Location | null>> =>
        refuelingsResult(async () => latestLocation(await requireOwner(), data.vehicleId))
    );

export const createRefuelingFn = createServerFn({ method: 'POST' })
    .validator(createRefuelingSchema)
    .handler(({ data: { vehicleId, ...input } }): Promise<RefuelingsResult<{ id: string }>> =>
        refuelingsResult(async () => createRefueling(await requireOwner(), vehicleId, input, wallClockNow()))
    );

export const updateRefuelingFn = createServerFn({ method: 'POST' })
    .validator(updateRefuelingSchema)
    .handler(({ data: { refuelingId, ...input } }): Promise<RefuelingsResult<void>> =>
        refuelingsResult(async () => updateRefueling(await requireOwner(), refuelingId, input, wallClockNow()))
    );

export const deleteRefuelingFn = createServerFn({ method: 'POST' })
    .validator(refuelingIdSchema)
    .handler(({ data }): Promise<RefuelingsResult<void>> =>
        refuelingsResult(async () => deleteRefueling(await requireOwner(), data.refuelingId))
    );
