import { createFileRoute } from '@tanstack/react-router';
import { readSessionUser } from '../../auth/session-cookie.server';
import { isVehiclesError } from '../../vehicles/vehicles.errors';
import { vehiclePictureParamsSchema } from '../../vehicles/vehicles.schema';
import { readVehiclePicture } from '../../vehicles/vehicles.server';

/** A refusal with no body, so it says nothing about whose picture it might be. */
function refuse(status: 401 | 404): Response {
    return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
}

// One size of a Vehicle's picture, for its owner only: anyone not logged in gets 401, and anyone else 404, as if the
// picture did not exist. A picture id is never reused, so the owner's browser may keep the file for good.
export const Route = createFileRoute('/vehicle-pictures/$pictureId/$size')({
    server: {
        handlers: {
            GET: async ({ params }) => {
                const parsed = vehiclePictureParamsSchema.safeParse(params);
                if (!parsed.success) {
                    return refuse(404);
                }
                const user = await readSessionUser();
                if (!user) {
                    return refuse(401);
                }
                try {
                    const picture = await readVehiclePicture(user, parsed.data.pictureId, parsed.data.size);
                    return new Response(new Uint8Array(picture), {
                        headers: {
                            'Content-Type': 'image/webp',
                            'Cache-Control': 'private, max-age=31536000, immutable',
                            'X-Content-Type-Options': 'nosniff'
                        }
                    });
                } catch (error) {
                    if (isVehiclesError(error)) {
                        return refuse(404);
                    }
                    throw error;
                }
            }
        }
    }
});
