import { expect } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails, findLink, waitForEmail } from './maildev';
import { PASSWORD, registerUser, submitLogin } from './users';
import { latestToast } from './toasts';
import { test } from './test';

const EMAIL = 'jana@example.com';
const NEW_EMAIL = 'jana.nova@example.com';
const NEW_PASSWORD = 'Zyxwvutsrq98';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

test('a User changes their username, email and password on the Profile page', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: EMAIL, username: 'jana' });
    await expect(latestToast(page, 'verify-created')).toBeVisible();
    await submitLogin(page, 'jana');
    await page.getByTestId('header_profile').click();
    await expect(page.getByTestId('profile')).toBeVisible();

    await page.getByTestId('profile-username').fill('jana.nova');
    await page.getByTestId('profile-username-submit').click();
    await expect(latestToast(page, 'profile-username-done')).toContainText('jana.nova');

    await page.getByTestId('profile-email').fill(NEW_EMAIL);
    await page.getByTestId('profile-email-current-password').fill(PASSWORD);
    await page.getByTestId('profile-email-submit').click();
    await expect(latestToast(page, 'profile-email-sent')).toContainText(
        `Na adresu ${NEW_EMAIL} sme poslali odkaz na overenie. E-mail sa zmení, až keď odkaz použijete. Odkaz platí 24 hodín a dá sa použiť iba raz.`
    );
    const verification = await waitForEmail(NEW_EMAIL);
    expect(verification.subject).toBe('Overenie novej e-mailovej adresy');
    expect((await waitForEmail(EMAIL)).subject).toBe('Žiadosť o zmenu e-mailovej adresy');
    await page.goto(findLink(verification, `${baseURL}/verify-email?token=`));
    await page.getByTestId('verify-email-submit').click();
    await expect(latestToast(page, 'verify-email-done')).toContainText(NEW_EMAIL);
    await page.getByTestId('header_profile').click();
    await expect(page.getByTestId('profile-email-current')).toContainText(NEW_EMAIL);

    await page.getByTestId('profile-current-password').fill(PASSWORD);
    await page.getByTestId('profile-password').fill(NEW_PASSWORD);
    await page.getByTestId('profile-password-confirmation').fill(NEW_PASSWORD);
    await page.getByTestId('profile-password-submit').click();
    await expect(latestToast(page, 'profile-password-done')).toBeVisible();

    await page.getByTestId('header_logout').click();
    await page.getByTestId('login-identifier').fill(NEW_EMAIL);
    await page.getByTestId('login-password').fill(NEW_PASSWORD);
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('dashboard_title')).toHaveText('Nástenka');
});
