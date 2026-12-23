import { join } from 'node:path';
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

/** The card of a Vehicle on the Vozidlá page, found by its title. */
function vehicleCard(page: Page, title: string) {
    return page.locator('button[data-testid^="vehicle-card-"]', { hasText: title });
}

test('a User adds a Vehicle and sees its card, edits it from the card and deletes it', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await expect(latestToast(page, 'verify-created')).toBeVisible();
    await submitLogin(page, 'jana');
    await expect(page.getByTestId('dashboard_title')).toBeVisible();

    await expect(page.getByTestId('header_menu_item_4')).toHaveAccessibleName('Vozidlá');
    await page.getByTestId('header_menu_item_4').click();
    await expect(page.getByTestId('vehicles-empty')).toBeVisible();

    await page.getByTestId('vehicles_action_0').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_PETROL_btn').click();
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_LPG_btn').click();
    await page.getByTestId('vehicle-first-registration').fill('05.03.2019');
    await page.getByTestId('vehicle-license-plate').fill('BA123XY');
    await page.getByTestId('vehicle-submit').click();
    await expect(latestToast(page, 'vehicles-notice')).toHaveText('Vozidlo Škoda Octavia bolo pridané.');

    const card = vehicleCard(page, 'Škoda Octavia');
    await expect(card).toBeVisible();
    await expect(card).toContainText('BA123XY · Benzín, LPG');

    await card.click();
    await expect(page.getByTestId('vehicle-edit')).toBeVisible();
    await expect(page.getByTestId('vehicle-first-registration')).toHaveValue('05.03.2019');
    await page.getByTestId('vehicle-model').fill('Octavia Combi');
    await page.getByTestId('vehicle-submit').click();
    await expect(latestToast(page, 'vehicles-notice')).toHaveText('Vozidlo Škoda Octavia Combi bolo uložené.');
    await expect(vehicleCard(page, 'Škoda Octavia Combi')).toBeVisible();

    const cardTestId = await vehicleCard(page, 'Škoda Octavia Combi').getAttribute('data-testid');
    await page.getByTestId(`${cardTestId}_action`).click();
    await expect(page.getByTestId('vehicles-delete-modal')).toContainText('Škoda Octavia Combi');
    await page.getByTestId('vehicles-delete-modal_confirm').click();
    await expect(latestToast(page, 'vehicles-notice')).toHaveText('Vozidlo Škoda Octavia Combi bolo odstránené.');
    await expect(page.getByTestId('vehicles-empty')).toBeVisible();
});

test('a User gives a Vehicle a HEIC picture, sees it on its card, replaces it and removes it; nobody else can load it', async ({
    page,
    baseURL,
    browser
}) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await page.getByTestId('header_menu_item_4').click();
    await page.getByTestId('vehicles_action_0').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_DIESEL_btn').click();
    await page.getByTestId('vehicle-submit').click();
    await vehicleCard(page, 'Škoda Octavia').click();
    await expect(page.getByTestId('vehicle-picture-none')).toBeVisible();

    await page.getByTestId('vehicle-picture-file_hidden-input').setInputFiles(join(import.meta.dirname, '../test/fixtures/vehicle.heic'));
    await page.getByTestId('vehicle-picture-submit').click();
    await expect(latestToast(page, 'vehicle-picture-notice')).toHaveText('Fotografia bola uložená.');
    const picture = page.getByTestId('vehicle-picture');
    // The fixture is 200 px wide once upright, and pictures are never enlarged.
    await expect(picture).toHaveJSProperty('naturalWidth', 200);
    // Shown in its own aspect ratio, not stretched to the Section's width.
    const shown = (await picture.boundingBox())!;
    const natural = await picture.evaluate((img: HTMLImageElement) => img.naturalWidth / img.naturalHeight);
    expect(shown.width / shown.height).toBeCloseTo(natural, 1);
    // Centered in the Section.
    const section = (await picture.locator('xpath=..').boundingBox())!;
    expect(shown.x + shown.width / 2).toBeCloseTo(section.x + section.width / 2, 0);
    const firstUrl = await picture.getAttribute('src');
    expect((await page.request.get(firstUrl!)).headers()['x-content-type-options']).toBe('nosniff');

    // Someone who is not logged in is refused the picture.
    const stranger = await browser.newContext({ baseURL });
    expect((await stranger.request.get(firstUrl!)).status()).toBe(401);
    await stranger.close();

    await page.getByTestId('vehicle-picture-file_hidden-input').setInputFiles(join(import.meta.dirname, '../test/fixtures/vehicle.heic'));
    await page.getByTestId('vehicle-picture-submit').click();
    await expect(picture).not.toHaveAttribute('src', firstUrl!);
    expect((await page.request.get(firstUrl!)).status()).toBe(404);
    const secondUrl = await picture.getAttribute('src');

    await page.getByTestId('vehicle-edit_back').click();
    const card = vehicleCard(page, 'Škoda Octavia');
    await expect(card.locator('[style*="vehicle-pictures"]')).toHaveCount(1);
    await card.click();

    await page.getByRole('button', { name: 'Odstrániť fotografiu' }).click();
    await page.getByTestId('vehicle-picture-remove-modal_confirm').click();
    await expect(latestToast(page, 'vehicle-picture-notice')).toHaveText('Fotografia bola odstránená.');
    await expect(page.getByTestId('vehicle-picture-none')).toBeVisible();
    expect((await page.request.get(secondUrl!)).status()).toBe(404);
});
