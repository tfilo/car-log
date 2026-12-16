import { expect, test } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { latestToast } from './toasts';
import { registerUser, submitLogin } from './users';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

/** A small backup: one Vehicle with a Refueling and an Expense. */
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
            fuels: ['PETROL'],
            refuelings: [
                {
                    fuel: 'PETROL',
                    amount: '38.20',
                    totalCost: '61.50',
                    odometer: 120500,
                    dateTime: '2026-03-01T14:05:00',
                    fullTank: true,
                    missed: false
                }
            ],
            expenses: [{ expenseType: 'STK', price: '45.00', odometer: 120600, dateTime: '2026-03-10T09:00:00', description: null }]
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
