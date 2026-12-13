import type { PictureSize } from './vehicles.schema';

/** Where the browser loads one size of a Vehicle's picture: the route that serves it to the Vehicle's owner only. */
export function vehiclePictureUrl(pictureId: string, size: PictureSize): string {
    return `/vehicle-pictures/${pictureId}/${size}`;
}
