import { expect, test, type Page } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { registerUser, submitLogin } from './users';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

/** The card of a Vehicle on the Vozidlá page, found by its title. */
function vehicleCard(page: Page, title: string) {
    return page.locator('button[data-testid^="vehicle-card-"]', { hasText: title });
}

test('a User adds a Vehicle and sees its card, edits it from the card and deletes it', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await expect(page.getByTestId('verify-created')).toBeVisible();
    await submitLogin(page, 'jana');
    await expect(page.getByTestId('dashboard_title')).toBeVisible();

    await expect(page.getByTestId('header_menu_item_1')).toHaveAccessibleName('Vozidlá');
    await page.getByTestId('header_menu_item_1').click();
    await expect(page.getByTestId('vehicles-empty')).toBeVisible();

    await page.getByTestId('vehicles-add').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_PETROL_btn').click();
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_LPG_btn').click();
    await page.getByTestId('vehicle-first-registration').fill('05.03.2019');
    await page.getByTestId('vehicle-license-plate').fill('BA123XY');
    await page.getByTestId('vehicle-submit').click();

    const card = vehicleCard(page, 'Škoda Octavia');
    await expect(card).toBeVisible();
    await expect(card).toContainText('BA123XY · Benzín, LPG');

    await card.click();
    await expect(page.getByTestId('vehicle-edit')).toBeVisible();
    await expect(page.getByTestId('vehicle-first-registration')).toHaveValue('05.03.2019');
    await page.getByTestId('vehicle-model').fill('Octavia Combi');
    await page.getByTestId('vehicle-submit').click();
    await expect(vehicleCard(page, 'Škoda Octavia Combi')).toBeVisible();

    const cardTestId = await vehicleCard(page, 'Škoda Octavia Combi').getAttribute('data-testid');
    await page.getByTestId(`${cardTestId}_action`).click();
    await expect(page.getByTestId('vehicles-delete-modal')).toContainText('Škoda Octavia Combi');
    await page.getByTestId('vehicles-delete-modal_confirm').click();
    await expect(page.getByTestId('vehicles-notice')).toContainText('Škoda Octavia Combi');
    await expect(page.getByTestId('vehicles-empty')).toBeVisible();
});

test('adding a Vehicle without a Fuel is refused on the form', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await expect(page.getByTestId('verify-created')).toBeVisible();
    await submitLogin(page, 'jana');
    await expect(page.getByTestId('dashboard_title')).toBeVisible();
    await page.goto('/vehicles/new');

    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-submit').click();

    await expect(page.getByTestId('vehicle-fuels_error_0')).toHaveText('Vyberte aspoň jedno palivo.');
    await expect(page.getByTestId('vehicle-new')).toBeVisible();
});
