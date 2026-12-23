import { expect, type Page } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { registerUser, submitLogin } from './users';
import { latestToast } from './toasts';
import { test } from './test';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

/** Adds a Full tank Refueling of Diesel from the Tankovanie page. */
async function addRefueling(page: Page, dateTime: string, amount: string, totalCost: string, odometer: string) {
    await page.getByTestId('refuelings_action_0').click();
    await page.getByTestId('refueling-amount').fill(amount);
    await page.getByTestId('refueling-total-cost').fill(totalCost);
    await page.getByTestId('refueling-odometer').fill(odometer);
    await page.getByTestId('refueling-date-time').fill(dateTime);
    await page.getByTestId('refueling-modal_confirm').click();
    await expect(latestToast(page, 'refuelings-notice')).toHaveText('Tankovanie bolo pridané.');
}

test('a User opens Štatistiky of their Vehicle and looks at all time and at a custom range', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');

    // A Vehicle with a Category, two Full tank Refuelings in March and an Expense in April.
    await page.getByTestId('header_menu_item_4').click();
    await page.getByTestId('vehicles_action_0').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_DIESEL_btn').click();
    await page.getByTestId('vehicle-submit').click();
    await page.locator('button[data-testid^="vehicle-card-"]', { hasText: 'Škoda Octavia' }).click();
    await page.getByTestId('categories-add').click();
    await page.getByTestId('category-name').fill('Servis');
    await page.getByTestId('category-modal_confirm').click();
    await expect(latestToast(page, 'categories-notice')).toHaveText('Kategória Servis bola pridaná.');
    await page.getByTestId('header_menu_item_1').click();
    await addRefueling(page, '01.03.2026 08:00:00', '40', '60', '50000');
    await addRefueling(page, '20.03.2026 08:00:00', '30', '48', '50500');
    await page.getByTestId('header_menu_item_2').click();
    await page.getByTestId('expenses_action_0').click();
    await page.getByTestId('expense-price').fill('120');
    await page.getByTestId('expense-date-time').fill('10.04.2026 09:00:00');
    await page.getByTestId('expense-modal_confirm').click();
    await expect(latestToast(page, 'expenses-notice')).toHaveText('Výdavok bol pridaný.');

    // Štatistiky shows the Vehicle in its URL, without a selector for a single Vehicle.
    await expect(page.getByTestId('header_menu_item_3')).toHaveAccessibleName('Štatistiky');
    await page.getByTestId('header_menu_item_3').click();
    await expect(page.getByTestId('statistics_title')).toHaveText('Štatistiky');
    await expect(page).toHaveURL(/\/statistics\?vehicleId=[0-9a-f-]{36}$/);
    await expect(page.getByTestId('vehicle-selector')).toHaveCount(0);

    // All time: the 500 km from the first Refueling are paid by the second one, 48 € (9,60 € per 100 km).
    await page.getByTestId('statistics-range').click();
    await page.getByTestId('statistics-range_option_ALL_TIME_btn').click();
    await expect(page).toHaveURL(/range=ALL_TIME/);
    await expect(page.getByTestId('statistics-shown-range')).toHaveText('Obdobie: celé obdobie');
    await expect(page.getByTestId('statistics-tile-refuelings')).toHaveText('108,00 €');
    await expect(page.getByTestId('statistics-tile-expenses')).toHaveText('120,00 €');
    await expect(page.getByTestId('statistics-tile-total')).toHaveText('228,00 €');
    await expect(page.getByTestId('statistics-tile-cost-per-100-km')).toHaveText('9,60 €');
    for (const chart of ['consumption', 'unit-price', 'expenses-by-category', 'monthly-costs']) {
        await expect(page.getByTestId(`statistics-${chart}`).getByRole('application')).toBeVisible();
    }
    await expect(page.getByTestId('statistics-expenses-by-category')).toContainText('Servis');

    // A custom range of April only has the Expense, but no Refueling to measure the km by.
    await page.getByTestId('statistics-range').click();
    await page.getByTestId('statistics-range_option_CUSTOM_btn').click();
    await page.getByTestId('statistics-from').fill('01.04.2026');
    await page.getByTestId('statistics-to').fill('30.04.2026');
    await page.getByTestId('statistics-apply').click();
    await expect(page).toHaveURL(/range=CUSTOM&from=2026-04-01&to=2026-04-30/);
    await expect(page.getByTestId('statistics-shown-range')).toHaveText('Obdobie: 01.04.2026 – 30.04.2026');
    await expect(page.getByTestId('statistics-tile-refuelings')).toHaveText('0,00 €');
    await expect(page.getByTestId('statistics-tile-total')).toHaveText('120,00 €');
    await expect(page.getByTestId('statistics-tile-cost-per-100-km')).toHaveText('–');
    await expect(page.getByTestId('statistics-consumption-empty')).toBeVisible();
});
