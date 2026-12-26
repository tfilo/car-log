import { expect } from '@playwright/test';
import { resetDatabase, withSessionsUnavailable } from './database';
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

test('a User gets a page of the app for a wrong address and for a page that fails, and goes on from both', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await expect(page.getByTestId('header_menu_item_0')).toHaveAttribute('aria-current', 'page');

    const response = await page.goto('/nic-tu-nie-je');
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('not-found')).toBeVisible();
    await expect(page.getByTestId('header_menu_item_0')).toBeVisible();
    await page.getByTestId('not-found-dashboard').click();
    await expect(page).toHaveURL('/');
    await expect(page.getByTestId('not-found')).toHaveCount(0);

    // Vozidlá fails in the browser, then again when the whole page is loaded from the server.
    await withSessionsUnavailable(async () => {
        await page.getByTestId('header_menu_item_4').click();
        await expect(page.getByTestId('route-error')).toBeVisible();
        const reloaded = page.waitForResponse((answer) => answer.request().isNavigationRequest());
        await page.getByTestId('route-error-retry').click();
        expect((await reloaded).status()).toBe(500);
        await expect(page.getByTestId('route-error')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('lang', 'sk');
    });
    await page.getByTestId('route-error-retry').click();
    await expect(page.getByTestId('vehicles_action_0')).toBeVisible();
    await expect(page).toHaveURL('/vehicles');
});
