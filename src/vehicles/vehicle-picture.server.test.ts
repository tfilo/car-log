import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createTestUser } from '../../test/test-user';
import { createTestVehicle } from '../../test/test-vehicle';
import type { SessionUser } from '../auth/auth.types';
import { getEnv } from '../config/env.server';
import { Role, UserState } from '../generated/prisma/client';
import { readPictureUpload } from './vehicle-picture.server';
import { VehiclesErrorCode } from './vehicles.errors';
import type { PictureId } from './vehicles.schema';
import { deleteUser } from '../users/users.server';
import { deleteVehicle, getVehicle, listVehicles, readVehiclePicture, removeVehiclePicture, setVehiclePicture } from './vehicles.server';

const NOW = '2026-12-13T10:00:00';

/**
 * A phone photo: 3200 × 1600 pixels as stored, with an EXIF Orientation of 6 (turn 90° clockwise to view, so it shows
 * as 1600 × 3200), the camera's make and a GPS position.
 */
async function phoneJpeg(): Promise<Buffer> {
    const jpeg = await sharp({ create: { width: 3200, height: 1600, channels: 3, background: { r: 200, g: 30, b: 30 } } })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .withExif({
            IFD0: { Make: 'TestCam' },
            IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '48/1 8/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '17/1 6/1 0/1' }
        })
        .toBuffer();
    // The test is only as good as its input: check it really carries what the upload must lose.
    const metadata = await sharp(jpeg).metadata();
    expect(metadata).toMatchObject({ orientation: 6, width: 3200, height: 1600 });
    expect(metadata.exif?.includes('TestCam')).toBe(true);
    return jpeg;
}

/** A file as the browser uploads it. */
function asUpload(file: Buffer): Blob {
    return new Blob([new Uint8Array(file)]);
}

/** The names of every picture file stored under UPLOAD_DIR. */
async function storedFiles(): Promise<string[]> {
    try {
        return (await readdir(join(getEnv().uploadDir, 'vehicles'))).sort();
    } catch {
        return [];
    }
}

describe('setVehiclePicture', () => {
    it('turns the picture upright, strips its metadata and stores it as WebP at most 800 px on its longer side', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);

        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);

        const { pictureId } = await getVehicle(jana, vehicleId);
        expect(pictureId).not.toBeNull();
        const picture = await sharp(await readVehiclePicture(jana, pictureId!)).metadata();
        // Upright, the photo is 1600 × 3200: its height is the longer side, so the height is limited.
        expect(picture).toMatchObject({ format: 'webp', width: 400, height: 800 });
        expect(picture.exif).toBeUndefined();
        expect(picture.xmp).toBeUndefined();
        expect(picture.icc).toBeUndefined();
        expect(picture.orientation).toBeUndefined();
        expect(await storedFiles()).toEqual([`${pictureId}.webp`]);
    });

    it('refuses a Vehicle that does not exist, and stores nothing', async () => {
        const jana = await createTestUser('jana', NOW);

        await expect(
            setVehiclePicture(jana, '019b1b5e-0000-7000-8000-000000000000', asUpload(await phoneJpeg()), NOW)
        ).rejects.toMatchObject({
            code: VehiclesErrorCode.VEHICLE_NOT_FOUND
        });
        expect(await storedFiles()).toEqual([]);
    });
});

/** The picture id of a Vehicle that has a picture. */
async function pictureOf(owner: SessionUser, vehicleId: string): Promise<PictureId> {
    const { pictureId } = await getVehicle(owner, vehicleId);
    expect(pictureId).not.toBeNull();
    return pictureId!;
}

function filesOf(pictureId: string): string[] {
    return [`${pictureId}.webp`];
}

/** A plain picture of `format`, 600 × 400 pixels. */
function plainPicture(format: 'png' | 'webp' | 'gif' | 'tiff' | 'avif'): Promise<Buffer> {
    return sharp({ create: { width: 600, height: 400, channels: 3, background: { r: 30, g: 120, b: 200 } } })
        .toFormat(format)
        .toBuffer();
}

/** A picture of one colour, `width` × `height` pixels. */
function solidPicture(width: number, height: number, format: 'png' | 'jpeg' | 'webp'): Promise<Buffer> {
    return sharp({ create: { width, height, channels: 3, background: { r: 30, g: 120, b: 200 } } })
        .toFormat(format)
        .toBuffer();
}

/**
 * An iPhone-style HEIC (HEVC) photo, made with libheif's `heif-enc --rotate-cw 90` from a 400 × 200 JPEG with a camera
 * make and a GPS position in its EXIF: it is stored 400 × 200 and shows as 200 × 400.
 */
function phoneHeic(): Promise<Buffer> {
    return readFile(join(import.meta.dirname, '../../test/fixtures/vehicle.heic'));
}

const TEN_MB = 10 * 1024 * 1024;

/** The first half of a file, as an interrupted upload leaves it. */
function halve(file: Buffer): Buffer {
    return file.subarray(0, Math.floor(file.length / 2));
}

describe('accepted and refused uploads', () => {
    it.each(['png', 'webp'] as const)('accepts a %s picture', async (format) => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);

        await setVehiclePicture(jana, vehicleId, asUpload(await plainPicture(format)), NOW);

        const picture = await sharp(await readVehiclePicture(jana, await pictureOf(jana, vehicleId))).metadata();
        expect(picture).toMatchObject({ format: 'webp', width: 600, height: 400 });
    });

    it('accepts a HEIC photo, turns it upright and strips its metadata', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        const heic = await phoneHeic();
        expect(heic.includes('TestCam')).toBe(true);

        await setVehiclePicture(jana, vehicleId, asUpload(heic), NOW);

        // The photo is 200 × 400 once upright: smaller than the limit, so it is not enlarged.
        const picture = await sharp(await readVehiclePicture(jana, await pictureOf(jana, vehicleId))).metadata();
        expect(picture).toMatchObject({ format: 'webp', width: 200, height: 400 });
        expect(picture.exif).toBeUndefined();
        expect(picture.xmp).toBeUndefined();
    });

    it.each([
        ['a GIF', () => plainPicture('gif')],
        ['a TIFF', () => plainPicture('tiff')],
        ['an AVIF', () => plainPicture('avif')],
        ['a text file', async () => Buffer.from('not a picture')],
        ['an empty file', async () => Buffer.alloc(0)],
        ['a JPEG cut off halfway', async () => halve(await phoneJpeg())],
        ['a HEIC cut off halfway', async () => halve(await phoneHeic())],
        ['exactly 10 MB of something else', async () => Buffer.alloc(TEN_MB, 1)]
    ])('refuses %s as an unsupported picture, and stores nothing', async (_, upload) => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);

        await expect(setVehiclePicture(jana, vehicleId, asUpload(await upload()), NOW)).rejects.toMatchObject({
            code: VehiclesErrorCode.PICTURE_UNSUPPORTED
        });
        expect((await getVehicle(jana, vehicleId)).pictureId).toBeNull();
        expect(await storedFiles()).toEqual([]);
    });

    it('accepts a picture of exactly 64 megapixels', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);

        await setVehiclePicture(jana, vehicleId, asUpload(await solidPicture(8000, 8000, 'png')), NOW);

        const picture = await sharp(await readVehiclePicture(jana, await pictureOf(jana, vehicleId))).metadata();
        expect(picture).toMatchObject({ width: 800, height: 800 });
    });

    it.each([
        ['a PNG', () => solidPicture(8001, 8000, 'png')],
        ['a JPEG', () => solidPicture(8001, 8000, 'jpeg')],
        ['a WebP', () => solidPicture(8000, 8001, 'webp')],
        // Decoding HEIC takes about 12 bytes a pixel, so it must be refused before it is decoded.
        ['a HEIC', () => readFile(join(import.meta.dirname, '../../test/fixtures/over-64-megapixels.heic'))]
    ])('refuses %s of just over 64 megapixels, and keeps the old picture', async (_, upload) => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);
        const pictureId = await pictureOf(jana, vehicleId);

        await expect(setVehiclePicture(jana, vehicleId, asUpload(await upload()), NOW)).rejects.toMatchObject({
            code: VehiclesErrorCode.PICTURE_TOO_MANY_PIXELS
        });
        expect(await pictureOf(jana, vehicleId)).toBe(pictureId);
        expect(await storedFiles()).toEqual(filesOf(pictureId));
    });

    it('refuses a file larger than 10 MB before reading it as a picture, and keeps the old picture', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);
        const pictureId = await pictureOf(jana, vehicleId);
        const jpeg = await phoneJpeg();
        const oversized = Buffer.concat([jpeg, Buffer.alloc(TEN_MB + 1 - jpeg.length)]);

        await expect(setVehiclePicture(jana, vehicleId, asUpload(oversized), NOW)).rejects.toMatchObject({
            code: VehiclesErrorCode.PICTURE_TOO_LARGE
        });
        expect(await pictureOf(jana, vehicleId)).toBe(pictureId);
        expect(await storedFiles()).toEqual(filesOf(pictureId));
    });
});

describe('picture size', () => {
    /** The width and height of the stored picture of `upload`. */
    async function storedSize(upload: Buffer): Promise<[number, number]> {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, vehicleId, asUpload(upload), NOW);
        const { width, height } = await sharp(await readVehiclePicture(jana, await pictureOf(jana, vehicleId))).metadata();
        return [width, height];
    }

    it('limits a landscape picture by its width', async () => {
        expect(await storedSize(await solidPicture(1600, 1200, 'jpeg'))).toEqual([800, 600]);
    });

    it('limits a portrait picture by its height', async () => {
        expect(await storedSize(await solidPicture(1200, 1600, 'jpeg'))).toEqual([600, 800]);
    });

    it('keeps a picture whose longer side is under 800 px at its own size', async () => {
        expect(await storedSize(await solidPicture(400, 600, 'png'))).toEqual([400, 600]);
    });
});

describe('replacing and removing a picture', () => {
    it('replaces the picture under a new id and deletes the old file', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);
        const old = await pictureOf(jana, vehicleId);

        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);

        const replacement = await pictureOf(jana, vehicleId);
        expect(replacement).not.toBe(old);
        expect(await storedFiles()).toEqual(filesOf(replacement));
        await expect(readVehiclePicture(jana, old)).rejects.toMatchObject({ code: VehiclesErrorCode.PICTURE_NOT_FOUND });
    });

    it('removes the picture and deletes its file', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);
        const pictureId = await pictureOf(jana, vehicleId);

        await removeVehiclePicture(jana, vehicleId, NOW);

        expect((await getVehicle(jana, vehicleId)).pictureId).toBeNull();
        expect(await storedFiles()).toEqual([]);
        await expect(readVehiclePicture(jana, pictureId)).rejects.toMatchObject({ code: VehiclesErrorCode.PICTURE_NOT_FOUND });
    });

    it('accepts removing a picture from a Vehicle that has none', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);

        await removeVehiclePicture(jana, vehicleId, NOW);

        expect((await getVehicle(jana, vehicleId)).pictureId).toBeNull();
    });

    it('shows the picture on the Vozidlá list', async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);

        expect(await listVehicles(jana)).toEqual([expect.objectContaining({ id: vehicleId, pictureId: await pictureOf(jana, vehicleId) })]);
    });
});

describe('ownership', () => {
    it("refuses to load, replace or remove the picture of someone else's Vehicle, and keeps it", async () => {
        const jana = await createTestUser('jana', NOW);
        const peter = await createTestUser('peter', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);
        const pictureId = await pictureOf(jana, vehicleId);

        await expect(readVehiclePicture(peter, pictureId)).rejects.toMatchObject({ code: VehiclesErrorCode.PICTURE_NOT_FOUND });
        await expect(setVehiclePicture(peter, vehicleId, asUpload(await phoneJpeg()), NOW)).rejects.toMatchObject({
            code: VehiclesErrorCode.VEHICLE_NOT_FOUND
        });
        await expect(removeVehiclePicture(peter, vehicleId, NOW)).rejects.toMatchObject({ code: VehiclesErrorCode.VEHICLE_NOT_FOUND });

        expect(await pictureOf(jana, vehicleId)).toBe(pictureId);
        expect(await storedFiles()).toEqual(filesOf(pictureId));
        expect(await readVehiclePicture(jana, pictureId)).toBeInstanceOf(Buffer);
    });

    it("does not take a Vehicle's id for a picture id", async () => {
        const jana = await createTestUser('jana', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);

        // The typecheck refuses it, and so does the service if it gets one anyway.
        // @ts-expect-error A Vehicle's id is not a PictureId.
        await expect(readVehiclePicture(jana, vehicleId)).rejects.toMatchObject({ code: VehiclesErrorCode.PICTURE_NOT_FOUND });
    });

    it("refuses an upload for someone else's Vehicle before looking at the file", async () => {
        const jana = await createTestUser('jana', NOW);
        const peter = await createTestUser('peter', NOW);
        const vehicleId = await createTestVehicle(jana, NOW);

        await expect(setVehiclePicture(peter, vehicleId, new Blob(['not a picture']), NOW)).rejects.toMatchObject({
            code: VehiclesErrorCode.VEHICLE_NOT_FOUND
        });
        expect(await storedFiles()).toEqual([]);
    });

    it('refuses an Admin the picture of a Vehicle that is not theirs', async () => {
        const jana = await createTestUser('jana', NOW);
        const admin = await createTestUser('admin', NOW, { role: Role.ADMIN });
        const vehicleId = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);

        await expect(readVehiclePicture(admin, await pictureOf(jana, vehicleId))).rejects.toMatchObject({
            code: VehiclesErrorCode.PICTURE_NOT_FOUND
        });
    });
});

describe('deleting the owner of a picture', () => {
    it('deletes the picture file with the Vehicle', async () => {
        const jana = await createTestUser('jana', NOW);
        const octavia = await createTestVehicle(jana, NOW);
        const fabia = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, octavia, asUpload(await phoneJpeg()), NOW);
        await setVehiclePicture(jana, fabia, asUpload(await phoneJpeg()), NOW);
        const kept = await pictureOf(jana, fabia);

        await deleteVehicle(jana, octavia);

        expect(await storedFiles()).toEqual(filesOf(kept));
    });

    it("deletes the picture files of all the User's Vehicles with the User, and keeps everyone else's", async () => {
        const admin = await createTestUser('admin', NOW, { role: Role.ADMIN });
        const peter = await createTestUser('peter', NOW, { state: UserState.DISABLED });
        const jana = await createTestUser('jana', NOW);
        await setVehiclePicture(peter, await createTestVehicle(peter, NOW), asUpload(await phoneJpeg()), NOW);
        await setVehiclePicture(peter, await createTestVehicle(peter, NOW), asUpload(await phoneJpeg()), NOW);
        await createTestVehicle(peter, NOW);
        const janasVehicle = await createTestVehicle(jana, NOW);
        await setVehiclePicture(jana, janasVehicle, asUpload(await phoneJpeg()), NOW);

        await deleteUser(admin, peter.id, 'peter');

        expect(await storedFiles()).toEqual(filesOf(await pictureOf(jana, janasVehicle)));
    });
});

describe('readPictureUpload', () => {
    const upload = (size: number) =>
        new Request('http://localhost:3000/vehicle-picture-upload', { method: 'POST', body: new Uint8Array(size) });

    it('returns a file of exactly 10 MB', async () => {
        expect((await readPictureUpload(upload(TEN_MB))).size).toBe(TEN_MB);
    });

    it('refuses a file one byte larger', async () => {
        await expect(readPictureUpload(upload(TEN_MB + 1))).rejects.toMatchObject({ code: VehiclesErrorCode.PICTURE_TOO_LARGE });
    });
});
