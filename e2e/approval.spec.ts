import { expect, test } from '@playwright/test';
import { PASSWORD, registerAccount, submitLogin } from './accounts';
import { resetDatabase } from './database';
import { clearEmails, findLink, waitForEmail } from './maildev';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

test('a new person registers, waits for Approval, an Admin approves them, and they log in', async ({ page, baseURL }) => {
    // The first account becomes the Admin.
    await registerAccount(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await expect(page.getByTestId('verify-created')).toBeVisible();

    await registerAccount(page, baseURL!, { email: 'peter@example.com', username: 'peter' });
    await expect(page.getByTestId('verify-created')).toHaveText('Účet bol vytvorený. Prihlásiť sa môžete, keď ho schváli správca.');

    // Until Approval, the Pending person cannot log in.
    await submitLogin(page, 'peter');
    await expect(page.getByTestId('form-error')).toHaveText('Váš účet ešte čaká na schválenie správcom.');

    // The Admin is told, and follows the link to Používatelia.
    const notice = await waitForEmail('jana@example.com');
    expect(notice.subject).toBe('Nový účet čaká na schválenie');
    await submitLogin(page, 'jana');
    await expect(page.getByTestId('dashboard_title')).toBeVisible();
    await page.goto(findLink(notice, `${baseURL}/users`));

    await expect(page.getByTestId('header_menu_item_1')).toHaveAccessibleName('Používatelia');
    await expect(page.getByTestId('users-state-peter')).toHaveText('Čaká na schválenie');
    await page.getByTestId('users-approve-peter').click();
    await expect(page.getByTestId('users-notice')).toHaveText('Účet peter bol schválený.');
    await expect(page.getByTestId('users-state-peter')).toHaveText('Aktívny');
    await expect(page.getByTestId('users-approve-peter')).toHaveCount(0);

    const approved = await waitForEmail('peter@example.com');
    expect(approved.subject).toBe('Váš účet bol schválený');

    await page.getByTestId('header_logout').click();
    await expect(page.getByTestId('login_title')).toBeVisible();
    await page.getByTestId('login-identifier').fill('peter');
    await page.getByTestId('login-password').fill(PASSWORD);
    await page.getByTestId('login-submit').click();

    // A User who is not an Admin has no Používatelia item, and the page sends them back to Nástenka.
    await expect(page.getByTestId('dashboard_title')).toBeVisible();
    await expect(page.getByTestId('header_menu_item_1')).toHaveCount(0);
    await page.goto('/users');
    await expect(page.getByTestId('dashboard_title')).toBeVisible();
});
