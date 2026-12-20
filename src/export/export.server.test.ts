import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createTestUser } from '../../test/test-user';
import { createTestVehicle } from '../../test/test-vehicle';
import { createCategory } from '../categories/categories.server';
import { getEnv } from '../config/env.server';
import { createExpense } from '../expenses/expenses.server';
import { Fuel } from '../generated/prisma/client';
import { checkImportFile } from '../import/import-check';
import { importBackup } from '../import/import.server';
import { createRefueling } from '../refuelings/refuelings.server';
import { getVehicle, listVehicles, setVehiclePicture } from '../vehicles/vehicles.server';
import { exportBackup, hasVehiclesToExport, type Backup } from './export.server';

const NOW = '2026-12-20T10:00:00';

async function jpeg(width: number, height: number): Promise<Blob> {
    const bytes = await sharp({ create: { width, height, channels: 3, background: { r: 30, g: 90, b: 200 } } })
        .jpeg()
        .toBuffer();
    return new Blob([new Uint8Array(bytes)]);
}

/** Jana's Octavia with a picture, two Fuels, Categories with and without Expenses, and records of every kind. */
async function janasData() {
    const jana = await createTestUser('jana', NOW);
    const vehicleId = await createTestVehicle(jana, NOW, {
        fuels: [Fuel.LPG, Fuel.PETROL],
        firstRegistration: '2019-03-05',
        licensePlate: 'BA123XY',
        vin: 'TMBJJ7NE0K0123456',
        colour: 'Modrá'
    });
    await setVehiclePicture(jana, vehicleId, await jpeg(1600, 1200), NOW);
    const oil = await createCategory(jana, vehicleId, { name: 'Olej', serviceIntervalKm: 15_000, serviceIntervalMonths: 12 }, NOW);
    await createCategory(jana, vehicleId, { name: 'Diaľničná známka', serviceIntervalKm: null, serviceIntervalMonths: 12 }, NOW);
    const refueling = { fullTank: true, missed: false, location: null };
    await createRefueling(
        jana,
        vehicleId,
        { ...refueling, fuel: Fuel.PETROL, amount: '40.5', totalCost: '65.2', odometer: 50_500, dateTime: '2026-03-10T08:00:00' },
        NOW
    );
    await createRefueling(
        jana,
        vehicleId,
        {
            fuel: Fuel.LPG,
            amount: '0.001',
            totalCost: '0',
            odometer: 50_120,
            dateTime: '2026-03-01T14:05:00',
            fullTank: false,
            missed: true,
            location: { latitude: 48.148598, longitude: 17.107748 }
        },
        NOW
    );
    await createExpense(
        jana,
        vehicleId,
        { categoryId: oil.id, price: '89.9', odometer: 50_200, dateTime: '2026-03-02T09:00:00', description: 'Castrol 5W-30' },
        NOW
    );
    return { jana, vehicleId };
}

describe('exportBackup', () => {
    it('writes every Vehicle with its picture, Fuels, Categories, Refuelings and Expenses, without ids or timestamps', async () => {
        const { jana, vehicleId } = await janasData();

        const backup = await exportBackup(jana);

        expect(backup).toEqual({
            format: 'car-log-backup',
            version: 1,
            vehicles: [
                {
                    manufacturer: 'Škoda',
                    model: 'Octavia',
                    firstRegistration: '2019-03-05',
                    licensePlate: 'BA123XY',
                    vin: 'TMBJJ7NE0K0123456',
                    colour: 'Modrá',
                    picture: expect.any(String),
                    fuels: [Fuel.PETROL, Fuel.LPG],
                    categories: [
                        { name: 'Diaľničná známka', serviceIntervalKm: null, serviceIntervalMonths: 12 },
                        { name: 'Olej', serviceIntervalKm: 15_000, serviceIntervalMonths: 12 }
                    ],
                    refuelings: [
                        {
                            fuel: Fuel.LPG,
                            amount: '0.001',
                            totalCost: '0',
                            odometer: 50_120,
                            dateTime: '2026-03-01T14:05:00',
                            fullTank: false,
                            missed: true,
                            location: { latitude: 48.148598, longitude: 17.107748 }
                        },
                        {
                            fuel: Fuel.PETROL,
                            amount: '40.5',
                            totalCost: '65.2',
                            odometer: 50_500,
                            dateTime: '2026-03-10T08:00:00',
                            fullTank: true,
                            missed: false,
                            location: null
                        }
                    ],
                    expenses: [
                        { category: 'Olej', price: '89.9', odometer: 50_200, dateTime: '2026-03-02T09:00:00', description: 'Castrol 5W-30' }
                    ]
                }
            ]
        });
        const { pictureId } = await getVehicle(jana, vehicleId);
        const stored = await readFile(join(getEnv().uploadDir, 'vehicles', `${pictureId}.webp`));
        expect(Buffer.from(backup.vehicles[0].picture!, 'base64').equals(stored)).toBe(true);
    });

    it('writes a file the Import reads, which restores the same data into another User', async () => {
        const { jana } = await janasData();
        const backup = await exportBackup(jana);
        const content = JSON.stringify(backup);
        expect(checkImportFile(content).ok).toBe(true);

        const petra = await createTestUser('petra', NOW);
        await importBackup(petra, content, NOW);

        const withoutPictures = ({ vehicles, ...rest }: Backup) => ({
            ...rest,
            vehicles: vehicles.map((vehicle) => ({ ...vehicle, picture: null }))
        });
        const restored = await exportBackup(petra);
        expect(withoutPictures(restored)).toEqual(withoutPictures(backup));
        const picture = await sharp(Buffer.from(restored.vehicles[0].picture!, 'base64')).metadata();
        expect(picture).toMatchObject({ format: 'webp', width: 800, height: 600 });
    });

    it('writes only the User’s own Vehicles, by name', async () => {
        const jana = await createTestUser('jana', NOW);
        const petra = await createTestUser('petra', NOW);
        await createTestVehicle(jana, NOW, { manufacturer: 'Škoda', model: 'Fabia' });
        await createTestVehicle(jana, NOW, { manufacturer: 'Seat', model: 'Leon' });
        await createTestVehicle(petra, NOW, { manufacturer: 'Audi', model: 'A4' });

        const backup = await exportBackup(jana);

        expect(backup.vehicles.map(({ manufacturer, model }) => `${manufacturer} ${model}`)).toEqual(['Seat Leon', 'Škoda Fabia']);
        expect(
            backup.vehicles.map(({ picture, categories, refuelings, expenses }) => ({ picture, categories, refuelings, expenses }))
        ).toEqual([
            { picture: null, categories: [], refuelings: [], expenses: [] },
            { picture: null, categories: [], refuelings: [], expenses: [] }
        ]);
    });

    it('writes no picture when its file is gone', async () => {
        const { jana } = await janasData();
        await rm(join(getEnv().uploadDir, 'vehicles'), { recursive: true });

        expect((await exportBackup(jana)).vehicles[0].picture).toBeNull();
    });
});

describe('hasVehiclesToExport', () => {
    it('says whether the User has a Vehicle, whatever other Users have', async () => {
        const jana = await createTestUser('jana', NOW);
        const petra = await createTestUser('petra', NOW);
        await createTestVehicle(petra, NOW);

        expect(await hasVehiclesToExport(jana)).toBe(false);
        await createTestVehicle(jana, NOW);
        expect(await hasVehiclesToExport(jana)).toBe(true);
        expect(await listVehicles(jana)).toHaveLength(1);
    });
});
