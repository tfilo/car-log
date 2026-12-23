import { expect } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { registerUser, submitLogin } from './users';
import { latestToast } from './toasts';
import { test } from './test';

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
    await page.getByTestId('vehicles_action_0').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_DIESEL_btn').click();
    await page.getByTestId('vehicle-submit').click();
    await page.locator('button[data-testid^="vehicle-card-"]', { hasText: 'Škoda Octavia' }).click();
    await page.getByTestId('categories-add').click();
    await page.getByTestId('category-name').fill('Olej');
    await page.getByTestId('category-interval-km').fill('1000');
    await page.getByTestId('category-interval-months').fill('24');
    await page.getByTestId('category-modal_confirm').click();
    await expect(latestToast(page, 'categories-notice')).toHaveText('Kategória Olej bola pridaná.');

    // The new Category has nothing to count its interval from yet (no reading, no first registration), so it needs attention.
    await page.getByTestId('header_menu_item_0').click();
    await expect(page.getByTestId('dashboard-attention')).toContainText('Škoda Octavia');
    await expect(page.getByTestId('dashboard-attention')).toContainText('Olej');
    await expect(page.getByTestId('dashboard-attention')).toContainText('Nezaznamenané');
    const summary = page.getByRole('button', { name: 'Otvoriť tankovanie vozidla Škoda Octavia' });
    await expect(summary).toContainText('Stav tachometra: –');
    await expect(summary).toContainText('Vyžaduje pozornosť: 1');

    // Its Pridať tankovanie button opens the add form of Tankovanie with the Vehicle chosen.
    await page.getByRole('button', { name: 'Pridať tankovanie' }).click();
    await expect(page).toHaveURL(/\/refuelings\?vehicleId=[0-9a-f-]{36}&add=true$/);
    await page.getByTestId('refueling-amount').fill('40');
    await page.getByTestId('refueling-total-cost').fill('60');
    await page.getByTestId('refueling-odometer').fill('50120');
    await page.getByTestId('refueling-modal_confirm').click();
    await expect(latestToast(page, 'refuelings-notice')).toHaveText('Tankovanie bolo pridané.');
    await expect(page).toHaveURL(/\/refuelings\?vehicleId=[0-9a-f-]{36}$/);

    // Its Pridať výdavok button opens the add form of Výdavky. Once Olej is recorded, the panel shows what is left of its
    // interval: 1 000 km, which is Due soon, and about two years.
    await page.getByTestId('header_menu_item_0').click();
    await expect(summary).toContainText('Stav tachometra: 50 120 km');
    await page.getByRole('button', { name: 'Pridať výdavok' }).click();
    await expect(page).toHaveURL(/\/expenses\?vehicleId=[0-9a-f-]{36}&add=true$/);
    await page.getByTestId('expense-price').fill('45');
    await page.getByTestId('expense-odometer').fill('50120');
    await page.getByTestId('expense-modal_confirm').click();
    await expect(latestToast(page, 'expenses-notice')).toHaveText('Výdavok bol pridaný.');
    await expect(page).toHaveURL(/\/expenses\?vehicleId=[0-9a-f-]{36}$/);
    await page.getByTestId('header_menu_item_0').click();
    await expect(page.getByTestId('dashboard-attention')).toContainText('Blíži sa');
    await expect(page.getByTestId('dashboard-attention')).toContainText(/zostáva 1\s000\skm · zostáva 73\d dní/);

    // Clicking the summary opens Tankovanie with that Vehicle.
    await summary.click();
    await expect(page).toHaveURL(/\/refuelings\?vehicleId=[0-9a-f-]{36}$/);
    await expect(page.getByTestId('refuelings-table')).toContainText('50 120 km');
});
