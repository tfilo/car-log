import { expect } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { registerUser, submitLogin } from './users';
import { latestToast } from './toasts';
import { test } from './test';

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

test('a User creates a Category on the Vehicle, adds an Expense in it, and finds it in the list', async ({ page, baseURL }) => {
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    await submitLogin(page, 'jana');
    await page.getByTestId('header_menu_item_4').click();
    await page.getByTestId('vehicles_action_0').click();
    await page.getByTestId('vehicle-manufacturer').fill('Škoda');
    await page.getByTestId('vehicle-model').fill('Octavia');
    await page.getByTestId('vehicle-fuels').click();
    await page.getByTestId('vehicle-fuels_option_DIESEL_btn').click();
    await page.getByTestId('vehicle-submit').click();
    await expect(page.getByTestId('vehicles-grid')).toBeVisible();

    // A new Vehicle has no Categories, so Výdavky sends the User to the Vehicle's edit page to add one.
    await expect(page.getByTestId('header_menu_item_2')).toHaveAccessibleName('Výdavky');
    await page.getByTestId('header_menu_item_2').click();
    await expect(page).toHaveURL(/\/expenses\?vehicleId=[0-9a-f-]{36}$/);
    await expect(page.getByTestId('expenses-empty')).toBeVisible();
    await expect(page.getByTestId('expenses-table')).toBeHidden();
    await expect(page.getByTestId('expenses_action_0')).toHaveCount(0);
    await page.getByTestId('expenses-go-to-categories').click();

    await expect(page.getByTestId('vehicle-edit')).toBeVisible();
    await expect(page.getByTestId('categories-empty')).toBeVisible();
    await page.getByTestId('categories-add').click();
    await page.getByTestId('category-name').fill('  STK ');
    await page.getByTestId('category-modal_confirm').click();
    await expect(latestToast(page, 'categories-notice')).toHaveText('Kategória STK bola pridaná.');
    await expect(page.getByTestId('categories-table')).toContainText('STK');
    await page.getByTestId('categories-add').click();
    await page.getByTestId('category-name').fill('Umytie');
    await page.getByTestId('category-modal_confirm').click();
    await expect(latestToast(page, 'categories-notice')).toHaveText('Kategória Umytie bola pridaná.');

    await page.goBack();
    await expect(page.getByTestId('expenses_action_0')).toBeVisible();
    await page.getByTestId('expenses_action_0').click();
    await expect(page.getByTestId('expense-date-time')).not.toHaveValue('');
    await page.getByTestId('expense-price').fill('45,50');
    await page.getByTestId('expense-odometer').fill('50120');
    await page.getByTestId('expense-date-time').fill('01.03.2026 14:05:00');
    await page.getByTestId('expense-description').fill('Emisná kontrola');
    await page.getByTestId('expense-modal_confirm').click();

    await expect(latestToast(page, 'expenses-notice')).toHaveText('Výdavok bol pridaný.');
    const row = page.getByTestId('expenses-table').locator('tbody tr').first();
    await expect(row).toContainText('01.03.2026 14:05:00');
    await expect(row).toContainText('STK');
    await expect(row).toContainText('45,50 €');
    await expect(row).toContainText('50 120 km');
    await expect(row).toContainText('Emisná kontrola');
    await expect(page.getByTestId('expenses-empty')).toHaveCount(0);

    // Filtered by the other Category, the list loads again and has nothing to show; the Expense returns with its own.
    await page.getByTestId('expenses-category-filter').click();
    await page.getByRole('option', { name: 'Umytie' }).click();
    await expect(page.getByTestId('expenses-empty')).toBeVisible();
    await expect(page.getByTestId('expenses-table')).toBeHidden();
    await page.getByTestId('expenses-category-filter').click();
    await page.getByRole('option', { name: 'STK' }).click();
    await expect(row).toContainText('Emisná kontrola');
    await expect(page.getByTestId('expenses-empty')).toHaveCount(0);

    // The Category now has an Expense, so it can be renamed but not deleted.
    await page.getByTestId('header_menu_item_4').click();
    await page.locator('button[data-testid^="vehicle-card-"]', { hasText: 'Škoda Octavia' }).click();
    await expect(page.getByTestId('categories-table_body_cell_0_1')).toHaveText('1');
    await expect(page.getByRole('button', { name: 'Kategóriu s výdavkami nie je možné odstrániť' })).toBeDisabled();
});
