import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createTestUser } from '../../test/test-user';
import { getEnv } from '../config/env.server';
import { db } from '../db.server';
import { Fuel } from '../generated/prisma/client';
import { listExpenses } from '../expenses/expenses.server';
import { listRefuelings } from '../refuelings/refuelings.server';
import { createVehicle, getVehicle, listVehicles, readVehiclePicture } from '../vehicles/vehicles.server';
import { ImportErrorCode, type ImportError } from './import.errors';
import { importBackup, readBackup } from './import.server';

const NOW = '2026-12-12T10:00:00';

/** A JPEG picture of `width` × `height` pixels, as base64. */
async function jpegBase64(width: number, height: number): Promise<string> {
    const jpeg = await sharp({ create: { width, height, channels: 3, background: { r: 30, g: 90, b: 200 } } })
        .jpeg()
        .toBuffer();
    return jpeg.toString('base64');
}

/** The names of every picture file stored under UPLOAD_DIR. */
async function storedFiles(): Promise<string[]> {
    try {
        return await readdir(join(getEnv().uploadDir, 'vehicles'));
    } catch {
        return [];
    }
}

function vehicle(change: Record<string, unknown> = {}) {
    return {
        manufacturer: 'Škoda',
        model: 'Octavia',
        firstRegistration: '2019-03-05',
        licensePlate: 'BA123XY',
        vin: 'TMBJJ7NE0K0123456',
        colour: 'Modrá',
        picture: null,
        fuels: ['PETROL', 'LPG'],
        categories: [
            { name: 'STK', serviceIntervalKm: null, serviceIntervalMonths: 24 },
            { name: 'Pneumatiky', serviceIntervalKm: null, serviceIntervalMonths: null }
        ],
        refuelings: [
            {
                fuel: 'PETROL',
                amount: '40.5',
                totalCost: '65.20',
                odometer: 50120,
                dateTime: '2026-03-01T14:05:00',
                fullTank: true,
                missed: false,
                location: { latitude: 48.148598, longitude: 17.107748 }
            },
            {
                fuel: 'LPG',
                amount: '30',
                totalCost: '24',
                odometer: 50120,
                dateTime: '2026-03-01T14:05:00',
                fullTank: false,
                missed: true,
                location: null
            }
        ],
        expenses: [
            { category: 'STK', price: '45.5', odometer: 50200, dateTime: '2026-03-02T09:00:00', description: 'Emisná kontrola' },
            { category: 'stk', price: '0', odometer: null, dateTime: '2026-04-02T09:00:00', description: null },
            { category: 'Pneumatiky', price: '320', odometer: 50300, dateTime: '2026-04-03T09:00:00', description: null }
        ],
        ...change
    };
}

function file(...vehicles: unknown[]): string {
    return JSON.stringify({ format: 'car-log-backup', version: 1, vehicles });
}

async function refusal(promise: Promise<unknown>): Promise<ImportError> {
    return promise.then(
        () => {
            throw new Error('Expected the Import to be refused');
        },
        (error: ImportError) => error
    );
}

describe('readBackup', () => {
    const TEN_MB = 10 * 1024 * 1024;

    const upload = (body: string) => new Request('http://localhost:3000/backup-import', { method: 'POST', body });

    it('returns the text of a file of exactly BACKUP_MAX_MB', async () => {
        const content = file(vehicle());
        const padding = ' '.repeat(TEN_MB - Buffer.byteLength(content));

        expect((await readBackup(upload(content + padding))) === content + padding).toBe(true);
    });

    it('refuses a file one byte larger, counting bytes and not characters', async () => {
        // "é" is one character of two bytes.
        const error = await refusal(readBackup(upload('é'.padEnd(TEN_MB, ' '))));

        expect(error.code).toBe(ImportErrorCode.INVALID_FILE);
        expect(error.issues).toEqual([{ vehicle: null, record: null, field: null, message: 'Súbor môže mať najviac 10 MB.' }]);
    });

    it('drops the byte order mark some editors add', async () => {
        expect(await readBackup(upload('\uFEFF{}'))).toBe('{}');
    });
});

describe('importBackup', () => {
    it('adds each Vehicle of the file with its Fuels, Refuelings and Expenses', async () => {
        const jana = await createTestUser('jana', NOW);

        expect(await importBackup(jana, file(vehicle()), NOW)).toEqual({ vehicles: 1, refuelings: 2, expenses: 3 });

        const [{ id: vehicleId }] = await listVehicles(jana);
        expect(await getVehicle(jana, vehicleId)).toEqual({
            id: vehicleId,
            manufacturer: 'Škoda',
            model: 'Octavia',
            firstRegistration: '2019-03-05',
            licensePlate: 'BA123XY',
            vin: 'TMBJJ7NE0K0123456',
            colour: 'Modrá',
            fuels: [Fuel.PETROL, Fuel.LPG],
            pictureId: null
        });
        const refuelings = await listRefuelings(jana, { vehicleId, page: 0, pageSize: 100, fuel: null });
        expect(
            refuelings.items.map(({ fuel, amount, totalCost, unitPrice, odometer, dateTime, fullTank, missed, latitude, longitude }) => ({
                fuel,
                amount,
                totalCost,
                unitPrice,
                odometer,
                dateTime,
                fullTank,
                missed,
                latitude,
                longitude
            }))
        ).toEqual([
            {
                fuel: Fuel.LPG,
                amount: '30.000',
                totalCost: '24.00',
                unitPrice: '0.800',
                odometer: 50120,
                dateTime: '2026-03-01T14:05:00',
                fullTank: false,
                missed: true,
                latitude: undefined,
                longitude: undefined
            },
            {
                fuel: Fuel.PETROL,
                amount: '40.500',
                totalCost: '65.20',
                unitPrice: '1.610',
                odometer: 50120,
                dateTime: '2026-03-01T14:05:00',
                fullTank: true,
                missed: false,
                latitude: 48.148598,
                longitude: 17.107748
            }
        ]);
        const expenses = await listExpenses(jana, { vehicleId, page: 0, pageSize: 100, categoryId: null });
        expect(
            expenses.items.map(({ categoryName, price, description, odometer, dateTime }) => ({
                categoryName,
                price,
                description,
                odometer,
                dateTime
            }))
        ).toEqual([
            { categoryName: 'Pneumatiky', price: '320.00', description: undefined, odometer: 50300, dateTime: '2026-04-03T09:00:00' },
            { categoryName: 'STK', price: '0.00', description: undefined, odometer: undefined, dateTime: '2026-04-02T09:00:00' },
            { categoryName: 'STK', price: '45.50', description: 'Emisná kontrola', odometer: 50200, dateTime: '2026-03-02T09:00:00' }
        ]);
    });

    it('creates each Vehicle’s own Categories with their Service intervals, those without Expenses too', async () => {
        const jana = await createTestUser('jana', NOW);
        const felicia = vehicle({
            model: 'Felicia',
            fuels: ['DIESEL'],
            categories: [
                { name: 'Olej', serviceIntervalKm: 15_000, serviceIntervalMonths: 12 },
                { name: 'Diaľničná známka', serviceIntervalKm: null, serviceIntervalMonths: null }
            ],
            refuelings: [],
            expenses: [{ category: 'olej', price: '100', odometer: 1000, dateTime: '2026-01-01T08:00:00', description: null }]
        });

        await importBackup(jana, file(vehicle(), felicia), NOW);

        const categories = await db.category.findMany({
            select: {
                name: true,
                serviceIntervalKm: true,
                serviceIntervalMonths: true,
                vehicle: { select: { model: true } },
                _count: { select: { expenses: true } }
            },
            orderBy: [{ vehicle: { model: 'asc' } }, { name: 'asc' }]
        });
        expect(categories).toEqual([
            {
                name: 'Diaľničná známka',
                serviceIntervalKm: null,
                serviceIntervalMonths: null,
                vehicle: { model: 'Felicia' },
                _count: { expenses: 0 }
            },
            { name: 'Olej', serviceIntervalKm: 15_000, serviceIntervalMonths: 12, vehicle: { model: 'Felicia' }, _count: { expenses: 1 } },
            {
                name: 'Pneumatiky',
                serviceIntervalKm: null,
                serviceIntervalMonths: null,
                vehicle: { model: 'Octavia' },
                _count: { expenses: 1 }
            },
            { name: 'STK', serviceIntervalKm: null, serviceIntervalMonths: 24, vehicle: { model: 'Octavia' }, _count: { expenses: 2 } }
        ]);
    });

    it('stores a picture as an upload is stored: WebP, at most VEHICLE_PICTURE_SIZE on its longer side', async () => {
        const jana = await createTestUser('jana', NOW);

        await importBackup(jana, file(vehicle({ picture: await jpegBase64(1600, 1200) }), vehicle({ model: 'Fabia' })), NOW);

        const [fabia, octavia] = await listVehicles(jana);
        expect(fabia.pictureId).toBeNull();
        const picture = await sharp(await readVehiclePicture(jana, octavia.pictureId!)).metadata();
        expect(picture).toMatchObject({ format: 'webp', width: 800, height: 600 });
        expect(await storedFiles()).toEqual([`${octavia.pictureId}.webp`]);
    });

    it('imports nothing, and keeps no picture, when a picture is not one an upload takes', async () => {
        const jana = await createTestUser('jana', NOW);
        const broken = vehicle({ model: 'Fabia', picture: Buffer.from('not a picture').toString('base64') });

        const error = await refusal(importBackup(jana, file(vehicle({ picture: await jpegBase64(10, 10) }), broken), NOW));

        expect(error.code).toBe(ImportErrorCode.INVALID_FILE);
        expect(error.issues).toEqual([
            { vehicle: 1, record: null, field: 'picture', message: 'Vyberte fotografiu vo formáte JPEG, PNG, WebP alebo HEIC.' }
        ]);
        expect(await db.vehicle.count()).toBe(0);
        expect(await storedFiles()).toEqual([]);
    });

    it('adds new Vehicles and never merges them into the User’s existing ones', async () => {
        const jana = await createTestUser('jana', NOW);
        const existing = await createVehicle(
            jana,
            {
                manufacturer: 'Škoda',
                model: 'Octavia',
                fuels: [Fuel.PETROL],
                firstRegistration: null,
                licensePlate: 'BA123XY',
                vin: 'TMBJJ7NE0K0123456',
                colour: null
            },
            NOW
        );

        await importBackup(jana, file(vehicle()), NOW);

        expect((await listVehicles(jana)).map(({ id }) => id)).toHaveLength(2);
        expect(await db.refueling.count({ where: { vehicleId: existing.id } })).toBe(0);
        expect(await db.vehicleFuel.count({ where: { vehicleId: existing.id } })).toBe(1);
    });

    it('imports nothing when any Vehicle breaks a rule, and lists every problem', async () => {
        const jana = await createTestUser('jana', NOW);
        const broken = vehicle({ model: 'Fabia', fuels: ['DIESEL'] });

        const error = await refusal(importBackup(jana, file(vehicle(), broken), NOW));

        expect(error.code).toBe(ImportErrorCode.INVALID_FILE);
        expect(error.issues.map(({ vehicle: at, record, field }) => ({ vehicle: at, record, field }))).toEqual([
            { vehicle: 1, record: { kind: 'REFUELING', index: 0 }, field: 'fuel' },
            { vehicle: 1, record: { kind: 'REFUELING', index: 1 }, field: 'fuel' }
        ]);
        expect(await db.vehicle.count()).toBe(0);
        expect(await db.category.count()).toBe(0);
        expect(await db.refueling.count()).toBe(0);
        expect(await db.expense.count()).toBe(0);
    });

    it('imports nothing when writing fails part way', async () => {
        const jana = await createTestUser('jana', NOW);
        const fabia = vehicle({
            model: 'Fabia',
            picture: await jpegBase64(10, 10),
            expenses: [{ category: 'STK', price: '1', odometer: null, dateTime: '2026-01-01T08:00:00', description: 'fails' }]
        });
        // The database refuses the second Vehicle's Expense, after the first Vehicle has been written.
        await db.$executeRaw`ALTER TABLE "Expense" ADD CONSTRAINT import_test_fails CHECK (description IS DISTINCT FROM 'fails')`;
        try {
            await expect(importBackup(jana, file(vehicle(), fabia), NOW)).rejects.toThrow(/import_test_fails/);
        } finally {
            await db.$executeRaw`ALTER TABLE "Expense" DROP CONSTRAINT import_test_fails`;
        }

        expect(await db.vehicle.count()).toBe(0);
        expect(await db.category.count()).toBe(0);
        expect(await db.refueling.count()).toBe(0);
        expect(await db.expense.count()).toBe(0);
        expect(await storedFiles()).toEqual([]);
    });
});
