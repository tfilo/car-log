// The files of Vehicle profile pictures under UPLOAD_DIR, outside the public folder. Each picture is one WebP file named
// after its picture id: `<id>.webp`. The configuration sets the most pixels its longer side may have. Only the vehicle
// services store and delete pictures here; they check who owns the Vehicle.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp, { type Metadata, type SharpOptions } from 'sharp';
import { getEnv } from '../config/env.server';
import { readBody } from '../request-body.server';
import { UnreadableHeicError, withHeicPixels } from './heic-decoder.server';
import { VehiclesError, VehiclesErrorCode } from './vehicles.errors';
import { MAX_PICTURE_BYTES, pictureIdSchema, type PictureId } from './vehicles.schema';

function pictureDir(): string {
    return join(getEnv().uploadDir, 'vehicles');
}

function picturePath(pictureId: PictureId): string {
    return join(pictureDir(), `${pictureId}.webp`);
}

/**
 * The most pixels a picture may have: enough for 50-megapixel Samsung and 48-megapixel iPhone photos. It is checked
 * from the file's header, before any decoding, so a small file that claims a huge picture (a decompression bomb) costs
 * nothing. Decoding a HEIC photo takes about 12 bytes a pixel; ADR 0003 records what one at this limit costs.
 */
const MAX_PIXELS = 64_000_000;

/** A picture sharp can read: the uploaded bytes, or the pixels of a decoded HEIC photo. */
type Decoded = { input: Buffer | Uint8ClampedArray; options: SharpOptions };

function unsupported(): VehiclesError {
    return new VehiclesError(VehiclesErrorCode.PICTURE_UNSUPPORTED);
}

/**
 * Gives `handle` the uploaded picture in a form sharp can read, and returns what it returns. The upload is recognised by
 * its content, whatever its name or stated type says. JPEG, PNG and WebP go to sharp as they are. A HEIC photo (HEIF
 * with HEVC) is decoded first, because sharp's prebuilt binaries cannot decode HEVC; the decoder applies its rotation
 * and mirroring and returns bare pixels, so no metadata survives. The next HEIC photo waits until `handle` is done
 * (ADR 0003).
 */
async function withDecoded<T>(upload: Buffer, handle: (decoded: Decoded) => Promise<T>): Promise<T> {
    let metadata: Metadata;
    try {
        // sharp refuses an empty buffer as soon as it is given one, so this awaits inside the try.
        metadata = await sharp(upload).metadata();
    } catch {
        throw unsupported();
    }
    if (metadata.width * metadata.height > MAX_PIXELS) {
        throw new VehiclesError(VehiclesErrorCode.PICTURE_TOO_MANY_PIXELS);
    }
    if (metadata.format === 'jpeg' || metadata.format === 'png' || metadata.format === 'webp') {
        return handle({ input: upload, options: { failOn: 'warning', limitInputPixels: MAX_PIXELS } });
    }
    if (metadata.format === 'heif' && metadata.compression === 'hevc') {
        try {
            return await withHeicPixels(upload, ({ width, height, data }) =>
                handle({ input: data, options: { raw: { width, height, channels: 4 }, limitInputPixels: MAX_PIXELS } })
            );
        } catch (error) {
            throw error instanceof UnreadableHeicError ? unsupported() : error;
        }
    }
    throw unsupported();
}

/**
 * The picture turned upright to match its EXIF Orientation and scaled down, keeping its aspect ratio, until its longer
 * side is at most `limit` pixels, as WebP. Turning it upright first means an upright portrait photo is limited by its
 * height. A smaller picture keeps its own size: enlarging it would only make a bigger, blurrier file. sharp writes no
 * metadata unless asked to, so EXIF (GPS included), XMP and ICC profiles are all dropped.
 */
async function toWebp({ input, options }: Decoded, limit: number): Promise<Buffer> {
    try {
        return await sharp(input, options)
            .autoOrient()
            .resize({ width: limit, height: limit, fit: 'inside', withoutEnlargement: true })
            .webp()
            .toBuffer();
    } catch {
        // The file looked like a supported picture, but its pixels are broken or cut off.
        throw unsupported();
    }
}

/** The picture file in an upload's body. Refuses one larger than MAX_PICTURE_BYTES, without reading more of it than that. */
export async function readPictureUpload(request: Request): Promise<Blob> {
    const bytes = await readBody(request, MAX_PICTURE_BYTES);
    if (!bytes) {
        throw new VehiclesError(VehiclesErrorCode.PICTURE_TOO_LARGE);
    }
    return new Blob([bytes]);
}

/**
 * Processes an uploaded picture and stores it under a new picture id, which it returns. Refuses a file larger
 * than MAX_PICTURE_BYTES, a picture of more than MAX_PIXELS, and anything that is not a readable JPEG, PNG, WebP or HEIC
 * picture.
 */
export async function storePicture(upload: Blob): Promise<PictureId> {
    // Checked before the file is copied into memory.
    if (upload.size > MAX_PICTURE_BYTES) {
        throw new VehiclesError(VehiclesErrorCode.PICTURE_TOO_LARGE);
    }
    const webp = await withDecoded(Buffer.from(await upload.arrayBuffer()), (decoded) => toWebp(decoded, getEnv().vehiclePictureSize));
    const pictureId = pictureIdSchema.parse(randomUUID());
    await mkdir(pictureDir(), { recursive: true });
    try {
        await writeFile(picturePath(pictureId), webp);
    } catch (error) {
        // No Vehicle refers to the picture yet: a partly written file would be left behind for good.
        await deletePictures([pictureId]);
        throw error;
    }
    return pictureId;
}

/** A stored picture, as WebP bytes, or null when its file is gone: the picture was just replaced or removed. */
export async function readPicture(pictureId: PictureId): Promise<Buffer | null> {
    try {
        return await readFile(picturePath(pictureId));
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return null;
        }
        throw error;
    }
}

/**
 * Deletes the file of each picture. It runs after the database no longer refers to them, so a file that cannot be
 * deleted is logged and left behind rather than failing an operation that has already succeeded.
 */
export async function deletePictures(pictureIds: PictureId[]): Promise<void> {
    await Promise.all(
        pictureIds.map(picturePath).map((path) =>
            rm(path, { force: true }).catch((error: unknown) => {
                console.error(`Could not delete the picture file ${path}`, error);
            })
        )
    );
}
