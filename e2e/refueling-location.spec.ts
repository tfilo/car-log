import { join } from 'node:path';
import { expect } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { registerUser, submitLogin } from './users';
import { latestToast } from './toasts';
import { test } from './test';

const BRATISLAVA = { latitude: 48.148598, longitude: 17.107748 };
const KOSICE = { latitude: 48.716386, longitude: 21.261075 };

// The device is in Bratislava, and the User allows the app to read its position.
test.use({ geolocation: BRATISLAVA, permissions: ['geolocation'] });

test.beforeEach(async ({ page }) => {
    await resetDatabase();
    await clearEmails();
    // OpenStreetMap is not asked for map pictures: any small picture stands in for a tile.
    await page.route('https://tile.openstreetmap.org/**', (route) =>
        route.fulfill({ path: join(import.meta.dirname, '../public/icons/icon-32.png') })
    );
});

test('a User records a Refueling where they are, moves its pin later, and finds it on the Štatistiky map', async ({
    page,
    context,
    baseURL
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
    await expect(page.getByTestId('vehicles-grid')).toBeVisible();

    // A new Refueling starts where the device is.
    await page.getByTestId('header_menu_item_1').click();
    await page.getByTestId('refuelings_action_0').click();
    const hint = page.getByTestId('refueling-location-hint');
    await expect(hint).toContainText('Poloha: 48,148598; 17,107748.');
    await expect(page.getByTestId('refueling-location').getByRole('button', { name: 'Poloha tankovania' })).toBeVisible();
    await expect(page.getByTestId('refueling-location').locator('img.leaflet-tile').first()).toHaveJSProperty('naturalWidth', 32);
    await page.getByTestId('refueling-amount').fill('40');
    await page.getByTestId('refueling-total-cost').fill('60');
    await page.getByTestId('refueling-odometer').fill('50000');
    await page.getByTestId('refueling-date-time').fill('01.03.2026 08:00:00');
    await page.getByTestId('refueling-modal_confirm').click();
    await expect(latestToast(page, 'refuelings-notice')).toHaveText('Tankovanie bolo pridané.');

    // Later, somewhere else, editing it keeps where it was recorded, until the User moves the pin by hand.
    await context.setGeolocation(KOSICE);
    await page.getByTestId('refuelings-table').locator('tbody tr').first().click();
    await expect(hint).toContainText('Poloha: 48,148598; 17,107748.');
    const map = page.getByTestId('refueling-location');
    // Away from the pin in the middle, the zoom buttons at the top left and the attribution at the bottom right.
    const box = (await map.boundingBox())!;
    await map.click({ position: { x: box.width * 0.75, y: box.height * 0.3 } });
    await expect(hint).not.toContainText('48,148598; 17,107748');
    await expect(hint).toContainText('Poloha: ');
    const moved = await hint.textContent();
    await page.getByTestId('refueling-modal_confirm').click();
    await expect(latestToast(page, 'refuelings-notice')).toHaveText('Tankovanie bolo uložené.');
    await page.getByTestId('refuelings-table').locator('tbody tr').first().click();
    await expect(hint).toHaveText(moved!);
    await page.getByTestId('refueling-modal_cancel').click();

    // Štatistiky shows the Refueling as a pin; its popup tells which one it is.
    await page.getByTestId('header_menu_item_3').click();
    await page.getByTestId('statistics-range').click();
    await page.getByTestId('statistics-range_option_ALL_TIME_btn').click();
    const pin = page.getByTestId('statistics-locations-map').getByRole('button', { name: '01.03.2026 08:00:00' });
    await pin.click();
    await expect(page.getByTestId('statistics-locations-map').locator('.leaflet-popup-content')).toContainText('Nafta');
    await expect(page.getByTestId('statistics-locations-map').locator('.leaflet-popup-content')).toContainText('60,00 €');
});
