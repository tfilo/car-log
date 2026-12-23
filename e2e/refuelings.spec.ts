import { expect, type Page } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { registerUser, submitLogin } from './users';
import { clickPageAction } from './page-actions';
import { latestToast } from './toasts';
import { test } from './test';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

/** Adds a Škoda Octavia that runs on Diesel, from the Vehicles page. */
async function addDieselVehicle(page: Page) {
    await clickPageAction(page, 'vehicles');
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_DIESEL_btn').click();
    await page.getByTestId('vehicle-submit').click();
    await expect(page.getByTestId('vehicles-grid')).toBeVisible();
}

test('a User adds a Refueling, sees its Unit price while typing, and finds it in the list', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await page.getByTestId('header_menu_item_4').click();
    await addDieselVehicle(page);

    await expect(page.getByTestId('header_menu_item_1')).toHaveAccessibleName('Tankovanie');
    await page.getByTestId('header_menu_item_1').click();
    // The URL names the Vehicle shown, so the page can be bookmarked.
    await expect(page).toHaveURL(/\/refuelings\?vehicleId=[0-9a-f-]{36}$/);
    await expect(page.getByTestId('refuelings-empty')).toBeVisible();
    await expect(page.getByTestId('refuelings-table')).toBeHidden();
    // With one Vehicle of one Fuel there is nothing to choose.
    await expect(page.getByTestId('vehicle-selector')).toHaveCount(0);
    await expect(page.getByTestId('refuelings-fuel-filter')).toHaveCount(0);

    await page.getByTestId('refuelings_action_0').click();
    await expect(page.getByTestId('refueling-full-tank')).toBeChecked();
    await expect(page.getByTestId('refueling-missed')).not.toBeChecked();
    await expect(page.getByTestId('refueling-date-time')).not.toHaveValue('');
    await page.getByTestId('refueling-amount').fill('40,5');
    await page.getByTestId('refueling-total-cost').fill('65,20');
    await expect(page.getByTestId('refueling-unit-price')).toHaveText('Jednotková cena: 1,610 €/l');
    await page.getByTestId('refueling-odometer').fill('50120');
    await page.getByTestId('refueling-date-time').fill('01.03.2026 14:05:00');
    await page.getByTestId('refueling-modal_confirm').click();

    await expect(latestToast(page, 'refuelings-notice')).toHaveText('Tankovanie bolo pridané.');
    const row = page.getByTestId('refuelings-table').locator('tbody tr').first();
    await expect(row).toContainText('01.03.2026 14:05:00');
    await expect(row).toContainText('40,5 l');
    await expect(row).toContainText('65,20 €');
    await expect(row).toContainText('1,610 €/l');
    await expect(row).toContainText('50 120 km');
    await expect(row).toContainText('Plná nádrž');
    await expect(page.getByTestId('refuelings-empty')).toHaveCount(0);

    // A second Full tank ends a stretch, so its row shows the stretch's Consumption: 30 l over 500 km.
    await page.getByTestId('refuelings_action_0').click();
    await page.getByTestId('refueling-amount').fill('30');
    await page.getByTestId('refueling-total-cost').fill('48,30');
    await page.getByTestId('refueling-odometer').fill('50620');
    await page.getByTestId('refueling-date-time').fill('08.03.2026 09:00:00');
    await page.getByTestId('refueling-modal_confirm').click();
    await expect(latestToast(page, 'refuelings-notice')).toHaveText('Tankovanie bolo pridané.');
    await expect(page.getByTestId('refuelings-table').locator('thead')).toContainText('Spotreba');
    await expect(row).toContainText('08.03.2026 09:00:00');
    await expect(row).toContainText('6,00 l/100 km');
});

test('on a phone, a User sees a Refueling as a compact row, edits it by tapping the row and deletes it', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await expect(page.getByTestId('dashboard_title')).toBeVisible();
    await page.goto('/vehicles');
    await addDieselVehicle(page);
    await page.goto('/refuelings');

    await clickPageAction(page, 'refuelings');
    await page.getByTestId('refueling-amount').fill('40,5');
    await page.getByTestId('refueling-total-cost').fill('65,20');
    await page.getByTestId('refueling-odometer').fill('50120');
    await page.getByTestId('refueling-date-time').fill('01.03.2026 14:05:00');
    await page.getByTestId('refueling-modal_confirm').click();
    await expect(latestToast(page, 'refuelings-notice')).toHaveText('Tankovanie bolo pridané.');

    // A narrow screen shows the rows laid out for it, not the wide Table.
    await expect(page.getByTestId('refuelings-table')).toBeHidden();
    const row = page.getByTestId('refuelings-table_mobile_row_0');
    await expect(row).toBeVisible();
    await expect(row).toContainText('40,5 l');
    await expect(row).toContainText('65,20 €');
    await expect(row).toContainText('01.03.2026 14:05:00');
    await expect(row).toContainText('Stav tachometra: 50 120 km · Plná nádrž');
    await expect(row).toContainText('Jednotková cena: 1,610 €/l');

    // Tapping the row opens it for editing.
    await row.getByText('65,20 €').click();
    await expect(page.getByTestId('refueling-modal')).toBeVisible();
    await page.getByTestId('refueling-total-cost').fill('66,00');
    await page.getByTestId('refueling-modal_confirm').click();
    await expect(latestToast(page, 'refuelings-notice')).toHaveText('Tankovanie bolo uložené.');
    await expect(row).toContainText('66,00 €');

    // The row's delete button asks first and does not also open the row.
    await row.getByRole('button', { name: 'Odstrániť tankovanie' }).click();
    await expect(page.getByTestId('refuelings-delete-modal')).toBeVisible();
    await expect(page.getByTestId('refueling-modal')).toHaveCount(0);
    await page.getByTestId('refuelings-delete-modal_confirm').click();
    await expect(latestToast(page, 'refuelings-notice')).toHaveText('Tankovanie 01.03.2026 14:05:00 bolo odstránené.');
    await expect(page.getByTestId('refuelings-empty')).toBeVisible();
});
