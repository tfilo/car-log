// The server function for Štatistiky. It resolves the session, validates the request and builds the statistics at the
// current wall-clock time. Its body runs only on the server.
import { createServerFn } from '@tanstack/react-start';
import { toResult } from '../action-result';
import { readSessionUser } from '../auth/session-cookie.server';
import { VehiclesError, VehiclesErrorCode, isVehiclesError } from '../vehicles/vehicles.errors';
import type { VehiclesResult } from '../vehicles/vehicles.functions';
import { wallClockNow } from '../wall-clock';
import { statisticsRequestSchema } from './statistics.schema';
import { vehicleStatistics, type VehicleStatistics } from './statistics.server';

export const statisticsFn = createServerFn({ method: 'GET' })
    .validator(statisticsRequestSchema)
    .handler(({ data }): Promise<VehiclesResult<VehicleStatistics>> =>
        toResult(isVehiclesError, async () => {
            const user = await readSessionUser();
            if (!user) {
                throw new VehiclesError(VehiclesErrorCode.UNAUTHENTICATED);
            }
            return vehicleStatistics(user, data.vehicleId, data.range, wallClockNow());
        })
    );
