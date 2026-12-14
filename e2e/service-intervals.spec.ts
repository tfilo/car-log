import { expect, test } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { registerUser, submitLogin } from './users';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

test('a User gives a Category a Service interval, records it, and sees its Service status', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await page.getByTestId('header_menu_item_3').click();
    await page.getByTestId('vehicles-add').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_DIESEL_btn').click();
    await page.getByTestId('vehicle-submit').click();
    await page.locator('button[data-testid^="vehicle-card-"]', { hasText: 'Škoda Octavia' }).click();

    // A Category with an interval but no Expenses yet is Never recorded.
    await page.getByTestId('categories-add').click();
    await page.getByTestId('category-name').fill('Výmena oleja');
    await page.getByTestId('category-interval-km').fill('15 000');
    await page.getByTestId('category-interval-months').fill('12');
    await page.getByTestId('category-modal_confirm').click();
    await expect(page.getByTestId('categories-notice')).toHaveText('Kategória Výmena oleja bola pridaná.');
    const row = page.getByTestId('categories-table').locator('tbody tr').first();
    await expect(row).toContainText('15 000 km · 12 mesiacov');
    await expect(row).toContainText('Nezaznamenané');

    // An Expense in it needs an Odometer reading, as the interval has a distance part.
    await page.getByTestId('header_menu_item_2').click();
    await page.getByTestId('expenses-add').click();
    await page.getByTestId('expense-price').fill('89');
    await page.getByTestId('expense-modal_confirm').click();
    await expect(page.getByTestId('expense-odometer_error_0')).toHaveText(
        'Kategória má servisný interval v km, preto zadajte stav tachometra.'
    );
    await page.getByTestId('expense-odometer').fill('50000');
    await page.getByTestId('expense-modal_confirm').click();
    await expect(page.getByTestId('expenses-notice')).toHaveText('Výdavok bol pridaný.');

    // Recorded just now at the Vehicle's highest reading, every 15 000 km or 12 months: OK. Every 1 000 km, the interval
    // runs out within 1 000 km: Due soon.
    await page.getByTestId('header_menu_item_3').click();
    await page.locator('button[data-testid^="vehicle-card-"]', { hasText: 'Škoda Octavia' }).click();
    await expect(row).toContainText('V poriadku');
    await row.click();
    await page.getByTestId('category-interval-km').fill('1000');
    await page.getByTestId('category-interval-months').fill('');
    await page.getByTestId('category-modal_confirm').click();
    await expect(page.getByTestId('categories-notice')).toHaveText('Kategória Výmena oleja bola uložená.');
    await expect(row).toContainText('1 000 km');
    await expect(row).toContainText('Blíži sa');
});
