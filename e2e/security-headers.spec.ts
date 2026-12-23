import { expect, type APIResponse } from '@playwright/test';
import { resetDatabase, withSessionsUnavailable } from './database';
import { clearEmails } from './maildev';
import { test } from './test';
import { registerUser, submitLogin } from './users';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

/** Expects the four security headers of an HTML page, and returns the nonce its scripts run with. */
async function expectPageHeaders(response: APIResponse): Promise<string> {
    const headers = response.headers();
    expect(headers['content-type']).toContain('text/html');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy']).toBe('geolocation=(self), camera=(), microphone=()');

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

    // Static files, one of them missing, the Export, and a redirect.
    const script = /src="(\/assets\/[^"]+\.js)"|import\("(\/assets\/[^"]+\.js)"\)/.exec(await login.text())!;
    for (const [path, status] of [
        [script[1] ?? script[2], 200],
        ['/favicon.ico', 200],
        ['/assets/missing.js', 404],
        ['/backup-export', 200],
        ['/', 200]
    ] as const) {
        const response = await page.request.get(path);
        expect(response.status(), path).toBe(status);
        expect(response.headers()['x-content-type-options'], path).toBe('nosniff');
    }
    const redirect = await page.request.get('/users/', { maxRedirects: 0 });
    expect(redirect.status()).toBe(307);
    expect(redirect.headers()['x-content-type-options']).toBe('nosniff');

    // A server function answers the app itself, and refuses another site.
    const answered = page.waitForResponse((response) => response.url().includes('/_serverFn/'));
    await page.getByTestId('header_menu_item_4').click();
    const answer = await answered;
    expect(answer.ok()).toBe(true);
    expect(answer.headers()['x-content-type-options']).toBe('nosniff');
    const refused = await page.request.fetch(answer.url(), {
        method: answer.request().method(),
        headers: { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example.com' }
    });
    expect(refused.status()).toBe(403);
    expect(refused.headers()['x-content-type-options']).toBe('nosniff');
});
