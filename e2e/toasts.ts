import { expect, type Page } from '@playwright/test';

/**
 * The newest toast message with this test id. Toasts stack, and a closing one stays in the page for its exit animation,
 * so several can carry the same test id; the newest is shown last.
 */
export function latestToast(page: Page, testId: string) {
    return page.getByTestId(testId).last();
}

/**
 * Closes every toast, as a User does: an error stays until closed, and the stack can cover the page's buttons. Tries
 * again until none is left, since a toast can still arrive. Newest first: a closing toast collapses, which moves the
 * toasts below it, not the ones above.
 */
export async function closeToasts(page: Page) {
    await expect(async () => {
        for (const close of (await page.locator('.Toastify__close-button').all()).reverse()) {
            await close.click({ timeout: 1000 });
        }
        await expect(page.locator('.Toastify__toast')).toHaveCount(0, { timeout: 1000 });
    }).toPass();
}
