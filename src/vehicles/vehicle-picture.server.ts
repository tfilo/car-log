// The files of Vehicle profile pictures under UPLOAD_DIR, outside the public folder. Each picture is two WebP files
// named after its picture id and its picture size: `<id>-large.webp` and `<id>-small.webp`. The configuration sets the
// most pixels each size's longer side may have. Only the vehicle services call this module; they check who owns the
// Vehicle.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import decodeHeic from 'heic-decode';
import sharp, { type Metadata, type SharpOptions } from 'sharp';
import { getEnv } from '../config/env.server';
import { VehiclesError, VehiclesErrorCode } from './vehicles.errors';
import { MAX_PICTURE_BYTES, pictureIdSchema, type PictureId, type PictureSize } from './vehicles.schema';

function pictureDir(): string {
    return join(getEnv().uploadDir, 'vehicles');
}

function picturePath(pictureId: PictureId, size: PictureSize): string {
    return join(pictureDir(), `${pictureId}-${size}.webp`);
}

/** The most pixels the longer side of a picture may have in `size`. */
function longerSideLimit(size: PictureSize): number {
    const { largeSize, smallSize } = getEnv().vehiclePicture;
    return size === 'large' ? largeSize : smallSize;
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
 * Recognises the upload by its content, whatever its name or stated type says. JPEG, PNG and WebP go to sharp as they
 * are. A HEIC photo (HEIF with HEVC) is decoded first, because sharp's prebuilt binaries cannot decode HEVC; the
 * decoder applies its rotation and mirroring and returns bare pixels, so no metadata survives.
 */
async function decode(upload: Buffer): Promise<Decoded> {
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
        return { input: upload, options: { failOn: 'warning', limitInputPixels: MAX_PIXELS } };
    }
    if (metadata.format === 'heif' && metadata.compression === 'hevc') {
        let heic: Awaited<ReturnType<typeof decodeHeic>>;
        try {
            heic = await decodeHeic({ buffer: upload });
        } catch {
            throw unsupported();
        }
        const { width, height, data } = heic;
        return { input: data, options: { raw: { width, height, channels: 4 }, limitInputPixels: MAX_PIXELS } };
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

/**
 * Processes an uploaded picture and stores both sizes under a new picture id, which it returns. Refuses a file larger
 * than MAX_PICTURE_BYTES, a picture of more than MAX_PIXELS, and anything that is not a readable JPEG, PNG, WebP or HEIC
 * picture.
 */
export async function storePicture(upload: Blob): Promise<PictureId> {
    // Checked before the file is copied into memory.
    if (upload.size > MAX_PICTURE_BYTES) {
        throw new VehiclesError(VehiclesErrorCode.PICTURE_TOO_LARGE);
    }
    const decoded = await decode(Buffer.from(await upload.arrayBuffer()));
    const [large, small] = await Promise.all([toWebp(decoded, longerSideLimit('large')), toWebp(decoded, longerSideLimit('small'))]);
    const pictureId = pictureIdSchema.parse(randomUUID());
    await mkdir(pictureDir(), { recursive: true });
    try {
        await writeFile(picturePath(pictureId, 'large'), large);
        await writeFile(picturePath(pictureId, 'small'), small);
    } catch (error) {
        // No Vehicle refers to the picture yet: a file written before the failure would be left behind for good.
        await deletePictures([pictureId]);
        throw error;
    }
    return pictureId;
}

/** One size of a stored picture, as WebP bytes, or null when its file is gone: the picture was just replaced or removed. */
export async function readPicture(pictureId: PictureId, size: PictureSize): Promise<Buffer | null> {
    try {
        return await readFile(picturePath(pictureId, size));
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return null;
        }
        throw error;
    }
}

/**
 * Deletes the files of each picture. It runs after the database no longer refers to them, so a file that cannot be
 * deleted is logged and left behind rather than failing an operation that has already succeeded.
 */
export async function deletePictures(pictureIds: PictureId[]): Promise<void> {
    const paths = pictureIds.flatMap((pictureId) => [picturePath(pictureId, 'large'), picturePath(pictureId, 'small')]);
    await Promise.all(
        paths.map((path) =>
            rm(path, { force: true }).catch((error: unknown) => {
                console.error(`Could not delete the picture file ${path}`, error);
            })
        )
    );
}
