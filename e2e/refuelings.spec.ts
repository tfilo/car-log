import { expect, test } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { registerUser, submitLogin } from './users';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

test('a User adds a Refueling, sees its Unit price while typing, and finds it in the list', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await page.getByTestId('header_menu_item_2').click();
    await page.getByTestId('vehicles-add').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_DIESEL_btn').click();
    await page.getByTestId('vehicle-submit').click();
    await expect(page.getByTestId('vehicles-grid')).toBeVisible();

    await expect(page.getByTestId('header_menu_item_1')).toHaveAccessibleName('Tankovanie');
    await page.getByTestId('header_menu_item_1').click();
    // The URL names the Vehicle shown, so the page can be bookmarked.
    await expect(page).toHaveURL(/\/refuelings\?vehicleId=[0-9a-f-]{36}$/);
    await expect(page.getByTestId('refuelings-empty')).toBeVisible();
    // With one Vehicle of one Fuel there is nothing to choose.
    await expect(page.getByTestId('vehicle-selector')).toHaveCount(0);
    await expect(page.getByTestId('refuelings-fuel-filter')).toHaveCount(0);

    await page.getByTestId('refuelings-add').click();
    await expect(page.getByTestId('refueling-full-tank')).toBeChecked();
    await expect(page.getByTestId('refueling-missed')).not.toBeChecked();
    await expect(page.getByTestId('refueling-date-time')).not.toHaveValue('');
    await page.getByTestId('refueling-amount').fill('40,5');
    await page.getByTestId('refueling-total-cost').fill('65,20');
    await expect(page.getByTestId('refueling-unit-price')).toHaveText('Jednotková cena: 1,610 €/l');
    await page.getByTestId('refueling-odometer').fill('50120');
    await page.getByTestId('refueling-date-time').fill('01.03.2026 14:05:00');
    await page.getByTestId('refueling-modal_confirm').click();

    await expect(page.getByTestId('refuelings-notice')).toHaveText('Tankovanie bolo pridané.');
    const row = page.getByTestId('refuelings-table').locator('tbody tr').first();
    await expect(row).toContainText('1.3.2026 14:05');
    await expect(row).toContainText('40,5 l');
    await expect(row).toContainText('65,20 €');
    await expect(row).toContainText('1,610 €/l');
    await expect(row).toContainText('50 120 km');
    await expect(row).toContainText('Plná nádrž');
    await expect(page.getByTestId('refuelings-empty')).toHaveCount(0);
});
