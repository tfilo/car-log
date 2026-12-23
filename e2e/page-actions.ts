import type { Page } from '@playwright/test';

/** tope-ui's `mobile` breakpoint (32rem): a narrower Page shows its actions in a menu instead of as buttons. */
const MOBILE_BREAKPOINT = 512;

/** Clicks the first action of the Page with this test id, opening the actions menu first on a phone. */
export async function clickPageAction(page: Page, pageTestId: string) {
    const viewport = page.viewportSize();
    if (viewport && viewport.width < MOBILE_BREAKPOINT) {
        await page.getByTestId(`${pageTestId}_actions`).click();
        await page.getByTestId(`${pageTestId}_actions_option_0`).click();
    } else {
        await page.getByTestId(`${pageTestId}_action_0`).click();
    }
}
