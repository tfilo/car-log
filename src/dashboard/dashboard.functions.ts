// The server function for Nástenka. It resolves the session and builds the dashboard at the current wall-clock time.
// Its body runs only on the server.
import { createServerFn } from '@tanstack/react-start';
import { toResult } from '../action-result';
import { readSessionUser } from '../auth/session-cookie.server';
import { VehiclesError, VehiclesErrorCode, isVehiclesError } from '../vehicles/vehicles.errors';
import type { VehiclesResult } from '../vehicles/vehicles.functions';
import { wallClockNow } from '../wall-clock';
import { dashboard, type Dashboard } from './dashboard.server';

export const dashboardFn = createServerFn({ method: 'GET' }).handler((): Promise<VehiclesResult<Dashboard>> =>
    toResult(isVehiclesError, async () => {
        const user = await readSessionUser();
        if (!user) {
            throw new VehiclesError(VehiclesErrorCode.UNAUTHENTICATED);
        }
        return dashboard(user, wallClockNow());
    })
);
