import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { SessionUser } from '../auth/auth.types';
import { getEnv } from '../config/env.server';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Fuel, Role, UserState } from '../generated/prisma/client';
import { VehiclesErrorCode } from './vehicles.errors';
import type { PictureId } from './vehicles.schema';
import { deleteUser } from '../users/users.server';
import {
    createVehicle,
    deleteVehicle,
    getVehicle,
    listVehicles,
    readVehiclePicture,
    removeVehiclePicture,
    setVehiclePicture
} from './vehicles.server';

const NOW = '2026-12-13T10:00:00';

async function createUser(username: string, role: Role = Role.USER, state: UserState = UserState.ACTIVE): Promise<SessionUser> {
    return db.user.create({
        data: {
            username,
            email: `${username}@example.com`,
            passwordHash: 'not-a-real-hash',
            passwordSetAt: toDbDateTime(NOW),
            role,
            state,
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        },
        select: { id: true, username: true, email: true, role: true }
    });
}

async function createOctavia(owner: SessionUser): Promise<string> {
    const { id } = await createVehicle(
        owner,
        {
            manufacturer: 'Škoda',
            model: 'Octavia',
            fuels: [Fuel.DIESEL],
            firstRegistration: null,
            licensePlate: null,
            vin: null,
            colour: null
        },
        NOW
    );
    return id;
}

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
    it('turns the picture upright, strips its metadata and stores it as WebP at most 1200 px and 640 px on its longer side', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);

        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);

        const { pictureId } = await getVehicle(jana, vehicleId);
        expect(pictureId).not.toBeNull();
        const large = await sharp(await readVehiclePicture(jana, pictureId!, 'large')).metadata();
        // Upright, the photo is 1600 × 3200: its height is the longer side, so the height is limited.
        expect(large).toMatchObject({ format: 'webp', width: 600, height: 1200 });
        expect(large.exif).toBeUndefined();
        expect(large.xmp).toBeUndefined();
        expect(large.icc).toBeUndefined();
        expect(large.orientation).toBeUndefined();
        const small = await sharp(await readVehiclePicture(jana, pictureId!, 'small')).metadata();
        expect(small).toMatchObject({ format: 'webp', width: 320, height: 640 });
        expect(small.exif).toBeUndefined();
        expect(await storedFiles()).toEqual([`${pictureId}-large.webp`, `${pictureId}-small.webp`].sort());
    });

    it('refuses a Vehicle that does not exist, and stores nothing', async () => {
        const jana = await createUser('jana');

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
    return [`${pictureId}-large.webp`, `${pictureId}-small.webp`].sort();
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
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);

        await setVehiclePicture(jana, vehicleId, asUpload(await plainPicture(format)), NOW);

        const small = await sharp(await readVehiclePicture(jana, await pictureOf(jana, vehicleId), 'small')).metadata();
        expect(small).toMatchObject({ format: 'webp', width: 600, height: 400 });
    });

    it('accepts a HEIC photo, turns it upright and strips its metadata', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        const heic = await phoneHeic();
        expect(heic.includes('TestCam')).toBe(true);

        await setVehiclePicture(jana, vehicleId, asUpload(heic), NOW);

        // The photo is 200 × 400 once upright: smaller than both sizes, so neither is enlarged.
        const large = await sharp(await readVehiclePicture(jana, await pictureOf(jana, vehicleId), 'large')).metadata();
        expect(large).toMatchObject({ format: 'webp', width: 200, height: 400 });
        expect(large.exif).toBeUndefined();
        expect(large.xmp).toBeUndefined();
        const small = await sharp(await readVehiclePicture(jana, await pictureOf(jana, vehicleId), 'small')).metadata();
        expect(small).toMatchObject({ format: 'webp', width: 200, height: 400 });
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
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);

        await expect(setVehiclePicture(jana, vehicleId, asUpload(await upload()), NOW)).rejects.toMatchObject({
            code: VehiclesErrorCode.PICTURE_UNSUPPORTED
        });
        expect((await getVehicle(jana, vehicleId)).pictureId).toBeNull();
        expect(await storedFiles()).toEqual([]);
    });

    it('accepts a picture of exactly 64 megapixels', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);

        await setVehiclePicture(jana, vehicleId, asUpload(await solidPicture(8000, 8000, 'png')), NOW);

        const large = await sharp(await readVehiclePicture(jana, await pictureOf(jana, vehicleId), 'large')).metadata();
        expect(large).toMatchObject({ width: 1200, height: 1200 });
    });

    it.each([
        ['a PNG', () => solidPicture(8001, 8000, 'png')],
        ['a JPEG', () => solidPicture(8001, 8000, 'jpeg')],
        ['a WebP', () => solidPicture(8000, 8001, 'webp')],
        // Decoding HEIC takes about 12 bytes a pixel, so it must be refused before it is decoded.
        ['a HEIC', () => readFile(join(import.meta.dirname, '../../test/fixtures/over-64-megapixels.heic'))]
    ])('refuses %s of just over 64 megapixels, and keeps the old picture', async (_, upload) => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);
        const pictureId = await pictureOf(jana, vehicleId);

        await expect(setVehiclePicture(jana, vehicleId, asUpload(await upload()), NOW)).rejects.toMatchObject({
            code: VehiclesErrorCode.PICTURE_TOO_MANY_PIXELS
        });
        expect(await pictureOf(jana, vehicleId)).toBe(pictureId);
        expect(await storedFiles()).toEqual(filesOf(pictureId));
    });

    it('refuses a file larger than 10 MB before reading it as a picture, and keeps the old picture', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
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

describe('picture sizes', () => {
    /** The dimensions of both stored sizes of `upload`. */
    async function storedSizes(upload: Buffer): Promise<{ large: [number, number]; small: [number, number] }> {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await setVehiclePicture(jana, vehicleId, asUpload(upload), NOW);
        const pictureId = await pictureOf(jana, vehicleId);
        const large = await sharp(await readVehiclePicture(jana, pictureId, 'large')).metadata();
        const small = await sharp(await readVehiclePicture(jana, pictureId, 'small')).metadata();
        return { large: [large.width, large.height], small: [small.width, small.height] };
    }

    it('limits a landscape picture by its width', async () => {
        expect(await storedSizes(await solidPicture(1600, 1200, 'jpeg'))).toEqual({ large: [1200, 900], small: [640, 480] });
    });

    it('limits a portrait picture by its height', async () => {
        expect(await storedSizes(await solidPicture(1200, 1600, 'jpeg'))).toEqual({ large: [900, 1200], small: [480, 640] });
    });

    it('keeps a picture whose longer side is under 640 px at its own size in both sizes', async () => {
        expect(await storedSizes(await solidPicture(400, 600, 'png'))).toEqual({ large: [400, 600], small: [400, 600] });
    });

    it('keeps a picture whose longer side is between 640 and 1200 px at its own size in the large size only', async () => {
        expect(await storedSizes(await solidPicture(500, 1000, 'png'))).toEqual({ large: [500, 1000], small: [320, 640] });
    });
});

describe('replacing and removing a picture', () => {
    it('replaces the picture under a new id and deletes the old files', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);
        const old = await pictureOf(jana, vehicleId);

        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);

        const replacement = await pictureOf(jana, vehicleId);
        expect(replacement).not.toBe(old);
        expect(await storedFiles()).toEqual(filesOf(replacement));
        await expect(readVehiclePicture(jana, old, 'small')).rejects.toMatchObject({ code: VehiclesErrorCode.PICTURE_NOT_FOUND });
    });

    it('removes the picture and deletes its files', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);
        const pictureId = await pictureOf(jana, vehicleId);

        await removeVehiclePicture(jana, vehicleId, NOW);

        expect((await getVehicle(jana, vehicleId)).pictureId).toBeNull();
        expect(await storedFiles()).toEqual([]);
        await expect(readVehiclePicture(jana, pictureId, 'large')).rejects.toMatchObject({ code: VehiclesErrorCode.PICTURE_NOT_FOUND });
    });

    it('accepts removing a picture from a Vehicle that has none', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);

        await removeVehiclePicture(jana, vehicleId, NOW);

        expect((await getVehicle(jana, vehicleId)).pictureId).toBeNull();
    });

    it('shows the picture on the Vozidlá list', async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);

        expect(await listVehicles(jana)).toEqual([expect.objectContaining({ id: vehicleId, pictureId: await pictureOf(jana, vehicleId) })]);
    });
});

describe('ownership', () => {
    it("refuses to load, replace or remove the picture of someone else's Vehicle, and keeps it", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const vehicleId = await createOctavia(jana);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);
        const pictureId = await pictureOf(jana, vehicleId);

        await expect(readVehiclePicture(peter, pictureId, 'large')).rejects.toMatchObject({ code: VehiclesErrorCode.PICTURE_NOT_FOUND });
        await expect(setVehiclePicture(peter, vehicleId, asUpload(await phoneJpeg()), NOW)).rejects.toMatchObject({
            code: VehiclesErrorCode.VEHICLE_NOT_FOUND
        });
        await expect(removeVehiclePicture(peter, vehicleId, NOW)).rejects.toMatchObject({ code: VehiclesErrorCode.VEHICLE_NOT_FOUND });

        expect(await pictureOf(jana, vehicleId)).toBe(pictureId);
        expect(await storedFiles()).toEqual(filesOf(pictureId));
        expect(await readVehiclePicture(jana, pictureId, 'small')).toBeInstanceOf(Buffer);
    });

    it("does not take a Vehicle's id for a picture id", async () => {
        const jana = await createUser('jana');
        const vehicleId = await createOctavia(jana);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);

        // The typecheck refuses it, and so does the service if it gets one anyway.
        // @ts-expect-error A Vehicle's id is not a PictureId.
        await expect(readVehiclePicture(jana, vehicleId, 'large')).rejects.toMatchObject({ code: VehiclesErrorCode.PICTURE_NOT_FOUND });
    });

    it("refuses an upload for someone else's Vehicle before looking at the file", async () => {
        const jana = await createUser('jana');
        const peter = await createUser('peter');
        const vehicleId = await createOctavia(jana);

        await expect(setVehiclePicture(peter, vehicleId, new Blob(['not a picture']), NOW)).rejects.toMatchObject({
            code: VehiclesErrorCode.VEHICLE_NOT_FOUND
        });
        expect(await storedFiles()).toEqual([]);
    });

    it('refuses an Admin the picture of a Vehicle that is not theirs', async () => {
        const jana = await createUser('jana');
        const admin = await createUser('admin', Role.ADMIN);
        const vehicleId = await createOctavia(jana);
        await setVehiclePicture(jana, vehicleId, asUpload(await phoneJpeg()), NOW);

        await expect(readVehiclePicture(admin, await pictureOf(jana, vehicleId), 'small')).rejects.toMatchObject({
            code: VehiclesErrorCode.PICTURE_NOT_FOUND
        });
    });
});

describe('deleting the owner of a picture', () => {
    it('deletes the picture files with the Vehicle', async () => {
        const jana = await createUser('jana');
        const octavia = await createOctavia(jana);
        const fabia = await createOctavia(jana);
        await setVehiclePicture(jana, octavia, asUpload(await phoneJpeg()), NOW);
        await setVehiclePicture(jana, fabia, asUpload(await phoneJpeg()), NOW);
        const kept = await pictureOf(jana, fabia);

        await deleteVehicle(jana, octavia);

        expect(await storedFiles()).toEqual(filesOf(kept));
    });

    it("deletes the picture files of all the User's Vehicles with the User, and keeps everyone else's", async () => {
        const admin = await createUser('admin', Role.ADMIN);
        const peter = await createUser('peter', Role.USER, UserState.DISABLED);
        const jana = await createUser('jana');
        await setVehiclePicture(peter, await createOctavia(peter), asUpload(await phoneJpeg()), NOW);
        await setVehiclePicture(peter, await createOctavia(peter), asUpload(await phoneJpeg()), NOW);
        await createOctavia(peter);
        const janasVehicle = await createOctavia(jana);
        await setVehiclePicture(jana, janasVehicle, asUpload(await phoneJpeg()), NOW);

        await deleteUser(admin, peter.id, 'peter');

        expect(await storedFiles()).toEqual(filesOf(await pictureOf(jana, janasVehicle)));
    });
});
