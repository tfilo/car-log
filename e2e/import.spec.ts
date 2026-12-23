import { readFile } from 'node:fs/promises';
import { expect, request } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { latestToast } from './toasts';
import { registerUser, submitLogin } from './users';
import { test } from './test';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

/** A small Backup: one Vehicle with a Category, a Refueling and an Expense. */
const BACKUP = {
    format: 'car-log-backup',
    version: 1,
    vehicles: [
        {
            manufacturer: 'Škoda',
            model: 'Fabia',
            firstRegistration: '2012-06-15',
            licensePlate: 'BA456ZZ',
            vin: null,
            colour: 'Biela',
            picture: null,
            fuels: ['PETROL'],
            categories: [{ name: 'STK', serviceIntervalKm: null, serviceIntervalMonths: 24 }],
            refuelings: [
                {
                    fuel: 'PETROL',
                    amount: '38.2',
                    totalCost: '61.5',
                    odometer: 120500,
                    dateTime: '2026-03-01T14:05:00',
                    fullTank: true,
                    missed: false,
                    location: null
                }
            ],
            expenses: [{ category: 'STK', price: '45', odometer: 120600, dateTime: '2026-03-10T09:00:00', description: null }]
        }
    ]
};

test('a User imports a backup on the Profile page and finds the new Vehicle', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await page.getByTestId('header_profile').click();
    await expect(page.getByTestId('profile')).toBeVisible();

    await page.getByTestId('import-file_hidden-input').setInputFiles({
        name: 'car-log-backup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(BACKUP))
    });
    await page.getByTestId('import-submit').click();
    await expect(latestToast(page, 'import-done')).toHaveText('Import je hotový. Pridané vozidlá: 1, tankovania: 1, výdavky: 1.');

    await page.getByTestId('header_menu_item_4').click();
    await expect(page.getByTestId('vehicles-grid')).toContainText('Škoda Fabia');
    await expect(page.getByTestId('vehicles-grid')).toContainText('BA456ZZ');
});

test('a refused backup imports nothing and its error toast lists the problems', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await page.getByTestId('header_profile').click();
    await expect(page.getByTestId('profile')).toBeVisible();

    const refused = { ...BACKUP, vehicles: [{ ...BACKUP.vehicles[0], colour: undefined }] };
    await page.getByTestId('import-file_hidden-input').setInputFiles({
        name: 'car-log-backup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(refused))
    });
    await page.getByTestId('import-submit').click();
    await expect(latestToast(page, 'import-error')).toHaveText(
        'Súbor sa nepodarilo importovať, nič sa neuložilo. Opravte chyby v zozname a skúste to znova.'
    );
    await expect(latestToast(page, 'import-error-details')).toHaveText('Vozidlo 1 (Škoda Fabia), pole colour: Chýba povinné pole.');

    await page.getByTestId('header_menu_item_4').click();
    await expect(page.getByTestId('vehicles-empty')).toBeVisible();
});

test('a User exports their Vehicles to a Backup file on the Profile page', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await page.getByTestId('header_profile').click();
    await expect(page.getByTestId('profile')).toBeVisible();
    // With no Vehicle there is nothing to export.
    await expect(page.getByTestId('export-download')).toBeDisabled();

    await page.getByTestId('import-file_hidden-input').setInputFiles({
        name: 'car-log-backup.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(BACKUP))
    });
    await page.getByTestId('import-submit').click();
    await expect(latestToast(page, 'import-done')).toBeVisible();

    const download = page.waitForEvent('download');
    await page.getByTestId('export-download').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^car-log-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(await readFile((await file.path())!, 'utf8'))).toEqual(BACKUP);

    // Without the User's session the Export gives nothing.
    const visitor = await request.newContext({ baseURL });
    const refused = await visitor.get('/backup-export');
    expect(refused.status()).toBe(401);
    expect(await refused.text()).toBe('');
    await visitor.dispose();
});
