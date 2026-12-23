import { expect } from '@playwright/test';
import { test } from './test';

test('a visitor who is not logged in is sent from the home page to login', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle('Denník vozidla');
    await expect(page).toHaveURL(/\/login\?redirect=%2F$/);
});
