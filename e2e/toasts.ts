import type { Page } from '@playwright/test';

/**
 * The newest toast message with this test id. Toasts stack, and a closing one stays in the page for its exit animation,
 * so several can carry the same test id; the newest is shown last.
 */
export function latestToast(page: Page, testId: string) {
    return page.getByTestId(testId).last();
}
