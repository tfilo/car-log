import { expect, type Page } from '@playwright/test';

/** Adds a Škoda Octavia that runs on Diesel, from the Vehicles page. */
export async function addDieselVehicle(page: Page) {
    await page.getByTestId('vehicles_action_0').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_DIESEL_btn').click();
    await page.getByTestId('vehicle-submit').click();
    await expect(page.getByTestId('vehicles-grid')).toBeVisible();
}
