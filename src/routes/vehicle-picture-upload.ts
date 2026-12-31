import { createFileRoute } from '@tanstack/react-router';
import { toResult } from '../action-result';
import { readSessionUser } from '../auth/session-cookie.server';
import { uploadResponse } from '../upload';
import { readPictureUpload } from '../vehicles/vehicle-picture.server';
import { VehiclesError, VehiclesErrorCode, isVehiclesError } from '../vehicles/vehicles.errors';
import type { VehiclesResult } from '../vehicles/vehicles.functions';
import { vehicleIdSchema } from '../vehicles/vehicles.schema';
import { setVehiclePicture } from '../vehicles/vehicles.server';
import { wallClockNow } from '../wall-clock';

// The upload of a Vehicle's picture: the request's body is the picture file, and `vehicleId` in the URL says whose it is.
// It is a route, not a server function, so that the session is checked before the body is read, and so that it has a
// limit of its own (src/upload.ts).
export const Route = createFileRoute('/vehicle-picture-upload')({
    server: {
        handlers: {
            POST: async ({ request }) => {
                const result: VehiclesResult<void> = await toResult(isVehiclesError, async () => {
                    const owner = await readSessionUser();
                    if (!owner) {
                        throw new VehiclesError(VehiclesErrorCode.UNAUTHENTICATED);
                    }
                    // The page always sends a valid id, so anything else is a broken request and throws.
                    const { vehicleId } = vehicleIdSchema.parse({ vehicleId: new URL(request.url).searchParams.get('vehicleId') });
                    await setVehiclePicture(owner, vehicleId, await readPictureUpload(request), wallClockNow());
                });
                return uploadResponse(result);
            }
        }
    }
});
