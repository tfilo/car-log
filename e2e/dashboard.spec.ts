import { expect, test } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { registerUser, submitLogin } from './users';
import { latestToast } from './toasts';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

test('a User sees on Nástenka what needs attention, adds records from it, and opens a Vehicle from its summary', async ({
    page,
    baseURL
}) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');

    // Without a Vehicle, Nástenka sends the User to Vozidlá.
    await expect(page.getByTestId('dashboard_title')).toHaveText('Nástenka');
    await expect(page.getByTestId('dashboard-no-vehicles')).toBeVisible();
    await page.getByTestId('dashboard-go-to-vehicles').click();
    await page.getByTestId('vehicles-add').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_DIESEL_btn').click();
    await page.getByTestId('vehicle-submit').click();
    await page.locator('button[data-testid^="vehicle-card-"]', { hasText: 'Škoda Octavia' }).click();
    await page.getByTestId('categories-add').click();
    await page.getByTestId('category-name').fill('STK');
    await page.getByTestId('category-interval-months').fill('24');
    await page.getByTestId('category-modal_confirm').click();
    await expect(latestToast(page, 'categories-notice')).toHaveText('Kategória STK bola pridaná.');

    // The new Category has no Expense yet, so it needs attention.
    await page.getByTestId('header_menu_item_0').click();
    await expect(page.getByTestId('dashboard-attention')).toContainText('Škoda Octavia');
    await expect(page.getByTestId('dashboard-attention')).toContainText('STK');
    await expect(page.getByTestId('dashboard-attention')).toContainText('Nezaznamenané');
    const summary = page.locator('button[data-testid^="dashboard-vehicle-"]', { hasText: 'Škoda Octavia' });
    await expect(summary).toContainText('Stav tachometra: –');
    await expect(summary).toContainText('Vyžaduje pozornosť: 1');

    // "+ Tankovanie" opens the add form of Tankovanie with the Vehicle chosen.
    await page.getByRole('button', { name: 'Pridať tankovanie vozidla Škoda Octavia' }).click();
    await expect(page).toHaveURL(/\/refuelings\?vehicleId=[0-9a-f-]{36}&add=true$/);
    await page.getByTestId('refueling-amount').fill('40');
    await page.getByTestId('refueling-total-cost').fill('60');
    await page.getByTestId('refueling-odometer').fill('50120');
    await page.getByTestId('refueling-modal_confirm').click();
    await expect(latestToast(page, 'refuelings-notice')).toHaveText('Tankovanie bolo pridané.');
    await expect(page).toHaveURL(/\/refuelings\?vehicleId=[0-9a-f-]{36}$/);

    // "+ Výdavok" opens the add form of Výdavky; recording STK takes it off the attention panel.
    await page.getByTestId('header_menu_item_0').click();
    await expect(summary).toContainText('Stav tachometra: 50 120 km');
    await page.getByRole('button', { name: 'Pridať výdavok vozidla Škoda Octavia' }).click();
    await page.getByTestId('expense-price').fill('45');
    await page.getByTestId('expense-modal_confirm').click();
    await expect(latestToast(page, 'expenses-notice')).toHaveText('Výdavok bol pridaný.');
    await page.getByTestId('header_menu_item_0').click();
    await expect(page.getByTestId('dashboard-attention-none')).toBeVisible();
    await expect(summary).toContainText('Vyžaduje pozornosť: 0');

    // Clicking the summary opens Tankovanie with that Vehicle.
    await summary.click();
    await expect(page).toHaveURL(/\/refuelings\?vehicleId=[0-9a-f-]{36}$/);
    await expect(page.getByTestId('refuelings-table')).toContainText('50 120 km');
});
