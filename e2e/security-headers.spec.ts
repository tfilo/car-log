import { join } from 'node:path';
import { expect, type APIResponse } from '@playwright/test';
import { resetDatabase, withSessionsUnavailable } from './database';
import { clearEmails } from './maildev';
import { test } from './test';
import { registerUser, submitLogin } from './users';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

/** What a page or a server function answer sends, exactly: a second `Cache-Control` header would be joined to it. */
const NOT_CACHED = 'private, no-store';

/** Expects the security headers of an HTML page, and returns the nonce its scripts run with. */
async function expectPageHeaders(response: APIResponse): Promise<string> {
    const headers = response.headers();
    expect(headers['content-type']).toContain('text/html');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy']).toBe('geolocation=(self), camera=(), microphone=()');
    expect(headers['cache-control']).toBe(NOT_CACHED);

    const directives = new Map(
        headers['content-security-policy'].split(';').map((directive) => {
            const [name, ...values] = directive.trim().split(' ');
            return [name, values.join(' ')];
        })
    );
    expect(directives.get('default-src')).toBe("'self'");
    expect(directives.get('object-src')).toBe("'none'");
    expect(directives.get('base-uri')).toBe("'self'");
    expect(directives.get('form-action')).toBe("'self'");
    expect(directives.get('frame-ancestors')).toBe("'none'");
    const nonce = /^'self' 'nonce-([^' ]{22,})'$/.exec(directives.get('script-src')!)?.[1];
    expect(nonce, 'script-src allows the app itself and one nonce, nothing else').toBeDefined();
    expect(await response.text()).toContain(`nonce="${nonce}"`);
    return nonce!;
}

test('every page sends the security headers with a new nonce, and every other response at least nosniff', async ({ page, baseURL }) => {
    // Pages of a visitor who is not logged in, the "not found" page included.
    const login = await page.request.get('/login');
    expect(login.status()).toBe(200);
    const nonces = [await expectPageHeaders(login), await expectPageHeaders(await page.request.get('/login'))];
    const notFound = await page.request.get('/no-such-page');
    expect(notFound.status()).toBe(404);
    nonces.push(await expectPageHeaders(notFound));

    // A User's page, and the error page they get when the server fails.
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await expect(page.getByTestId('dashboard_title')).toBeVisible();
    nonces.push(await expectPageHeaders(await page.request.get('/vehicles')));
    await withSessionsUnavailable(async () => {
        const failed = await page.request.get('/vehicles');
        expect(failed.status()).toBe(500);
        nonces.push(await expectPageHeaders(failed));
    });
    expect(new Set(nonces).size).toBe(nonces.length);

    // Static files, one of them missing, the Export and the health check, each with its own caching, and a redirect.
    const script = /src="(\/assets\/[^"]+\.js)"|import\("(\/assets\/[^"]+\.js)"\)/.exec(await login.text())!;
    for (const [path, status, cacheControl] of [
        [script[1] ?? script[2], 200, 'public, max-age=31536000, immutable'],
        ['/favicon.ico', 200, undefined],
        ['/assets/missing.js', 404, 'no-store'],
        ['/backup-export', 200, 'no-store'],
        ['/health', 200, 'no-store'],
        ['/', 200, NOT_CACHED]
    ] as const) {
        const response = await page.request.get(path);
        expect(response.status(), path).toBe(status);
        expect(response.headers()['x-content-type-options'], path).toBe('nosniff');
        expect(response.headers()['cache-control'], path).toBe(cacheControl);
    }
    const redirect = await page.request.get('/users/', { maxRedirects: 0 });
    expect(redirect.status()).toBe(307);
    expect(redirect.headers()['x-content-type-options']).toBe('nosniff');

    // A server function answers the app itself, refuses another site (also under another spelling of its path), and
    // fails without a function to call.
    const answered = page.waitForResponse((response) => response.url().includes('/_serverFn/'));
    await page.getByTestId('header_menu_item_4').click();
    const answer = await answered;
    expect(answer.ok()).toBe(true);
    expect(answer.headers()['x-content-type-options']).toBe('nosniff');
    expect(answer.headers()['cache-control']).toBe(NOT_CACHED);
    for (const url of [answer.url(), answer.url().replace('/_serverFn/', '/%5FserverFn/')]) {
        const refused = await page.request.fetch(url, {
            method: answer.request().method(),
            headers: { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example.com' }
        });
        expect(refused.status(), url).toBe(403);
        expect(refused.headers()['x-content-type-options'], url).toBe('nosniff');
        expect(refused.headers()['cache-control'], url).toBe(NOT_CACHED);
    }
    const failed = await page.request.get('/_serverFn/');
    expect(failed.status()).toBe(500);
    expect(failed.headers()['cache-control']).toBe(NOT_CACHED);
});

test('after logout the Back button does not show a Vehicle, whose picture alone may stay in the browser', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await page.getByTestId('header_menu_item_4').click();
    await page.getByTestId('vehicles_action_0').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_DIESEL_btn').click();
    await page.getByTestId('vehicle-submit').click();
    await page.locator('button[data-testid^="vehicle-card-"]', { hasText: 'Škoda Octavia' }).click();
    await page.getByTestId('vehicle-picture-file_hidden-input').setInputFiles(join(import.meta.dirname, '../test/fixtures/vehicle.heic'));
    await page.getByTestId('vehicle-picture-submit').click();
    const pictureUrl = (await page.getByTestId('vehicle-picture').getAttribute('src'))!;
    expect((await page.request.get(pictureUrl)).headers()['cache-control']).toBe('private, max-age=31536000, immutable');

    // Both pages are loaded as documents, not by the app's own navigation: only then does Back ask the browser's cache.
    await page.reload();
    await expect(page.getByTestId('vehicle-model')).toHaveValue('Octavia');
    await page.goto('/');
    await expect(page.getByTestId('dashboard_title')).toBeVisible();
    await page.getByTestId('header_logout').click();
    await expect(page.getByTestId('login-identifier')).toBeVisible();
    // Back over the dashboard, which the login page followed without loading a document, to the Vehicle's page.
    await page.evaluate(() => history.go(-2));
    await page.waitForURL(/\/login\?redirect=.*vehicles/);
    await expect(page.getByTestId('login-identifier')).toBeVisible();
    await expect(page.getByTestId('vehicle-edit')).toHaveCount(0);
});
