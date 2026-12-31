import { expect } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails, findLink, waitForEmail } from './maildev';
import { registerUser } from './users';
import { latestToast } from './toasts';
import { test } from './test';

const EMAIL = 'jana@example.com';
const USERNAME = 'jana';
const NEW_PASSWORD = 'Zyxwvutsrq98';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

test('a User who forgot their password requests a link, sets a new password and logs in with it', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: EMAIL, username: USERNAME });
    await expect(latestToast(page, 'verify-created')).toBeVisible();
    await clearEmails();

    await page.goto('/login');
    await page.getByTestId('login-forgot-password').click();
    await page.getByTestId('forgot-password-identifier').fill(USERNAME);
    await page.getByTestId('forgot-password-submit').click();
    await expect(latestToast(page, 'forgot-password-sent')).toContainText('Odkaz platí 1 hodinu a dá sa použiť iba raz.');

    const email = await waitForEmail(EMAIL);
    expect(email.subject).toBe('Nastavenie nového hesla');
    await page.goto(findLink(email, `${baseURL}/reset-password?token=`));

    await page.getByTestId('reset-password-password').fill(NEW_PASSWORD);
    await page.getByTestId('reset-password-password-confirmation').fill(NEW_PASSWORD);
    await page.getByTestId('reset-password-submit').click();
    await expect(latestToast(page, 'reset-password-done')).toBeVisible();

    await expect(page.getByTestId('login')).toBeVisible();
    await page.getByTestId('login-identifier').fill(USERNAME);
    await page.getByTestId('login-password').fill(NEW_PASSWORD);
    await page.getByTestId('login-submit').click();

    await expect(page.getByTestId('dashboard_title')).toHaveText('Nástenka');
});
