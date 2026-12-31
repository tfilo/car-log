import { expect } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails, findLink, waitForEmail } from './maildev';
import { latestToast } from './toasts';
import { test } from './test';

const EMAIL = 'jana@example.com';
const USERNAME = 'jana';
const PASSWORD = 'Abcdefghij12';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

test('the first person registers, verifies the email, logs in as Admin and logs out', async ({ page, baseURL }) => {
    // Nobody is logged in, so the app opens on login.
    await page.goto('/');
    await expect(page).toHaveURL(/\/login\?redirect=/);

    await page.getByTestId('login-register').click();
    await page.getByTestId('register-email').fill(EMAIL);
    await page.getByTestId('register-submit').click();
    await expect(latestToast(page, 'register-email-sent')).toContainText(
        `Na adresu ${EMAIL} sme poslali odkaz na overenie. Odkaz platí 24 hodín a dá sa použiť iba raz.`
    );

    const email = await waitForEmail(EMAIL);
    expect(email.subject).toBe('Overenie e-mailovej adresy');
    await page.goto(findLink(email, `${baseURL}/register/verify?token=`));

    await page.getByTestId('verify-username').fill(USERNAME);
    await page.getByTestId('verify-password').fill(PASSWORD);
    await page.getByTestId('verify-password-confirmation').fill(PASSWORD);
    await page.getByTestId('verify-submit').click();
    await expect(latestToast(page, 'verify-created')).toHaveText('Účet bol vytvorený. Teraz sa môžete prihlásiť.');

    await expect(page.getByTestId('login')).toBeVisible();
    await page.getByTestId('login-identifier').fill(USERNAME);
    await page.getByTestId('login-password').fill(PASSWORD);
    await page.getByTestId('login-submit').click();

    await expect(page.getByTestId('dashboard_title')).toHaveText('Nástenka');
    await expect(page.getByTestId('header_menu_item_0')).toHaveAccessibleName('Nástenka');
    const cookies = await page.context().cookies();
    expect(cookies.find((cookie) => cookie.name === 'session')).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' });

    await page.getByTestId('header_logout').click();
    await expect(page.getByTestId('login_title')).toHaveText('Prihlásenie');
    await expect(page.getByTestId('header_logout')).toHaveCount(0);

    // The session is gone, so the dashboard sends the visitor back to login.
    await page.goto('/');
    await expect(page.getByTestId('login_title')).toBeVisible();
});
