import type { PictureId } from './vehicles.schema';

/** Where the browser loads a Vehicle's picture: the route that serves it to the Vehicle's owner only. */
export function vehiclePictureUrl(pictureId: PictureId): string {
    return `/vehicle-pictures/${pictureId}`;
}
