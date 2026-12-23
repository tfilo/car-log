import { expect } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails, findLink, waitForEmail } from './maildev';
import { registerUser, submitLogin } from './users';
import { clickPageAction } from './page-actions';
import { closeToasts, latestToast } from './toasts';
import { test } from './test';

const PETER_PASSWORD = 'Zyxwvutsrq98';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

test('an Admin creates a User, who sets their password by email; the Admin disables, promotes and deletes them', async ({
    browser,
    page,
    baseURL
}) => {
    // The first User becomes the Admin.
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await expect(latestToast(page, 'verify-created')).toBeVisible();
    await submitLogin(page, 'jana');
    await expect(page.getByTestId('dashboard_title')).toBeVisible();
    await page.goto('/users');

    // The Admin cannot disable or demote themselves while they are the only Admin.
    await page.getByTestId('users-disable-jana').click();
    await expect(latestToast(page, 'users-error')).toContainText('aspoň jedného aktívneho správcu');
    await page.getByTestId('users-role-jana').click();
    await expect(latestToast(page, 'users-error')).toContainText('aspoň jedného aktívneho správcu');
    await closeToasts(page);

    await page.getByTestId('users_action_0').click();
    await page.getByTestId('users-create-email').fill('peter@example.com');
    await page.getByTestId('users-create-username').fill('peter');
    await page.getByTestId('users-create-modal_confirm').click();
    await expect(page.getByTestId('users-create-modal')).toBeHidden();
    await expect(latestToast(page, 'users-notice')).toHaveText(
        'Používateľ peter bol vytvorený a dostal e-mail s odkazom na nastavenie hesla.'
    );
    await expect(page.getByTestId('users-state-peter')).toHaveText('Aktívny');

    // A second User with the same username is refused on the form.
    await page.getByTestId('users_action_0').click();
    await page.getByTestId('users-create-email').fill('other@example.com');
    await page.getByTestId('users-create-username').fill('peter');
    await page.getByTestId('users-create-modal_confirm').click();
    await expect(page.getByTestId('users-create-username_error_0')).toHaveText('Toto používateľské meno už niekto používa.');
    await page.getByTestId('users-create-modal_cancel').click();
    await expect(page.getByTestId('users-create-modal')).toBeHidden();

    // Peter is told a User was created for him, sets his password on the same page as "Zabudnuté heslo" and logs in,
    // in his own browser.
    const email = await waitForEmail('peter@example.com');
    expect(email.subject).toBe('Bol vám vytvorený účet');
    const peterContext = await browser.newContext();
    const peterPage = await peterContext.newPage();
    await peterPage.goto(findLink(email, `${baseURL}/reset-password?token=`));
    await peterPage.getByTestId('reset-password-password').fill(PETER_PASSWORD);
    await peterPage.getByTestId('reset-password-password-confirmation').fill(PETER_PASSWORD);
    await peterPage.getByTestId('reset-password-submit').click();
    await expect(latestToast(peterPage, 'reset-password-done')).toBeVisible();
    await expect(peterPage.getByTestId('login')).toBeVisible();
    await peterPage.getByTestId('login-identifier').fill('peter');
    await peterPage.getByTestId('login-password').fill(PETER_PASSWORD);
    await peterPage.getByTestId('login-submit').click();
    await expect(peterPage.getByTestId('dashboard_title')).toBeVisible();

    // Disabling ends Peter's session at once.
    await page.getByTestId('users-disable-peter').click();
    await expect(latestToast(page, 'users-notice')).toHaveText('Používateľ peter bol deaktivovaný a odhlásený.');
    await expect(page.getByTestId('users-state-peter')).toHaveText('Deaktivovaný');
    await peterPage.reload();
    await expect(peterPage.getByTestId('login_title')).toBeVisible();
    await peterContext.close();

    await page.getByTestId('users-role-peter').click();
    await expect(latestToast(page, 'users-notice')).toHaveText('Používateľ peter je teraz správca.');

    // The delete is confirmed by typing the username exactly.
    await page.getByTestId('users-delete-peter').click();
    await page.getByTestId('users-delete-username').fill('pete');
    await page.getByTestId('users-delete-modal_confirm').click();
    await expect(page.getByTestId('users-delete-modal')).toBeVisible();
    await expect(page.getByTestId('users-state-peter')).toHaveText('Deaktivovaný');
    await page.getByTestId('users-delete-username').fill('peter');
    await page.getByTestId('users-delete-modal_confirm').click();
    await expect(latestToast(page, 'users-notice')).toHaveText(
        'Používateľ peter bol natrvalo odstránený spolu so všetkými svojimi údajmi.'
    );
    await expect(page.getByTestId('users-state-peter')).toHaveCount(0);
});

test('on a phone, an Admin sees each User as a compact row and disables and deletes a User from it', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await expect(page.getByTestId('dashboard_title')).toBeVisible();
    await page.goto('/users');

    // A narrow screen shows the rows laid out for it, not the wide Table.
    await expect(page.getByTestId('users-table')).toBeHidden();
    const jana = page.getByTestId('users-table_mobile_row_0');
    await expect(jana).toContainText('jana');
    await expect(jana).toContainText('jana@example.com');
    await expect(jana).toContainText('Rola: Správca');
    await expect(page.getByTestId('users-state-mobile-jana')).toHaveText('Aktívny');

    await clickPageAction(page, 'users');
    await page.getByTestId('users-create-email').fill('peter@example.com');
    await page.getByTestId('users-create-username').fill('peter');
    await page.getByTestId('users-create-modal_confirm').click();
    await expect(page.getByTestId('users-create-modal')).toBeHidden();
    // Rows are ordered by username.
    const peter = page.getByTestId('users-table_mobile_row_1');
    await expect(peter).toContainText('peter@example.com');
    await expect(peter).toContainText('Rola: Používateľ');
    await expect(page.getByTestId('users-state-mobile-peter')).toHaveText('Aktívny');

    await page.getByTestId('users-disable-mobile-peter').click();
    await expect(latestToast(page, 'users-notice')).toHaveText('Používateľ peter bol deaktivovaný a odhlásený.');
    await expect(page.getByTestId('users-state-mobile-peter')).toHaveText('Deaktivovaný');

    await page.getByTestId('users-delete-mobile-peter').click();
    await page.getByTestId('users-delete-username').fill('peter');
    await page.getByTestId('users-delete-modal_confirm').click();
    await expect(latestToast(page, 'users-notice')).toHaveText(
        'Používateľ peter bol natrvalo odstránený spolu so všetkými svojimi údajmi.'
    );
    await expect(page.getByTestId('users-state-mobile-peter')).toHaveCount(0);
});
