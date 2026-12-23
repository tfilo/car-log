import { expect } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { registerUser, submitLogin } from './users';
import { test } from './test';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

test('a User sees a loader over the old page while the page chosen in the header loads', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await expect(page.getByTestId('header_menu_item_0')).toHaveAttribute('aria-current', 'page');

    // Hold the server functions behind the navigation until the loader has been checked.
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
        release = resolve;
    });
    await page.route('**/_serverFn/**', async (route) => {
        await released;
        await route.continue();
    });

    await page.getByTestId('header_menu_item_4').click();

    await expect(page.getByTestId('page-loading')).toBeVisible();
    await expect(page.getByTestId('header_menu_item_4')).toHaveAttribute('aria-current', 'page');

    release();

    await expect(page.getByTestId('page-loading')).toHaveCount(0);
    await expect(page.getByTestId('vehicles_action_0')).toBeVisible();
});
