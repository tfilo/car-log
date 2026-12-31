import { createFileRoute } from '@tanstack/react-router';
import { toResult } from '../action-result';
import { readSessionUser } from '../auth/session-cookie.server';
import { readBody } from '../request-body.server';
import { uploadResponse } from '../upload';
import { VehiclesError, VehiclesErrorCode, isVehiclesError } from '../vehicles/vehicles.errors';
import type { VehiclesResult } from '../vehicles/vehicles.functions';
import { MAX_PICTURE_BYTES, vehicleIdSchema } from '../vehicles/vehicles.schema';
import { setVehiclePicture } from '../vehicles/vehicles.server';
import { wallClockNow } from '../wall-clock';

// The upload of a Vehicle's picture: the request's body is the picture file, and `vehicleId` in the URL says whose it is.
// It is a route, not a server function, so that the session is checked before the body is read, and so that it has a
// limit of its own (src/upload.ts).
export const Route = createFileRoute('/vehicle-picture-upload')({
    server: {
        handlers: {
            POST: async ({ request }) => {
                // The page always sends a valid id, so anything else is a broken request.
                const params = vehicleIdSchema.safeParse({ vehicleId: new URL(request.url).searchParams.get('vehicleId') });
                if (!params.success) {
                    return new Response(null, { status: 400, headers: { 'Cache-Control': 'no-store' } });
                }
                const result: VehiclesResult<void> = await toResult(isVehiclesError, async () => {
                    const owner = await readSessionUser();
                    if (!owner) {
                        throw new VehiclesError(VehiclesErrorCode.UNAUTHENTICATED);
                    }
                    const picture = await readBody(request, MAX_PICTURE_BYTES);
                    if (!picture) {
                        throw new VehiclesError(VehiclesErrorCode.PICTURE_TOO_LARGE);
                    }
                    await setVehiclePicture(owner, params.data.vehicleId, new Blob([picture]), wallClockNow());
                });
                return uploadResponse(result);
            }
        }
    }
});
