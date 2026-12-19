import { expect, type Page } from '@playwright/test';
import { findLink, waitForEmail } from './maildev';
import { latestToast } from './toasts';

export const PASSWORD = 'Abcdefghij12';

/** Registers a User through the UI: email, the emailed verification link, then username and password. Returns once the User exists. */
export async function registerUser(page: Page, baseURL: string, { email, username }: { email: string; username: string }) {
    await page.goto('/register');
    await page.getByTestId('register-email').fill(email);
    await page.getByTestId('register-submit').click();
    await expect(latestToast(page, 'register-email-sent')).toContainText(email);

    const verification = await waitForEmail(email);
    await page.goto(findLink(verification, `${baseURL}/register/verify?token=`));
    await page.getByTestId('verify-username').fill(username);
    await page.getByTestId('verify-password').fill(PASSWORD);
    await page.getByTestId('verify-password-confirmation').fill(PASSWORD);
    await page.getByTestId('verify-submit').click();
    // Wait until the User exists, so a login right after does not race the registration.
    await expect(latestToast(page, 'verify-created')).toBeVisible();
}

/** Fills in and submits the login form. */
export async function submitLogin(page: Page, identifier: string) {
    await page.goto('/login');
    await page.getByTestId('login-identifier').fill(identifier);
    await page.getByTestId('login-password').fill(PASSWORD);
    await page.getByTestId('login-submit').click();
}
