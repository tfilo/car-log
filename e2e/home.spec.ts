import { expect, test } from '@playwright/test';

test('home page loads', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle('Denník vozidla');
});

var unusedBreakage: any = 1;
