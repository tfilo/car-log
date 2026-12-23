import { expect, test as base, type BrowserContext } from '@playwright/test';

/** Playwright's `test`, which also fails when a page violated its Content Security Policy, in any browser context the test opens. */
export const test = base.extend<{ cspViolations: void }>({
    cspViolations: [
        async ({ browser, context }, use) => {
            const violations: string[] = [];
            // Chromium reports each violation in the console, as "… violates the following Content Security Policy directive …".
            const watch = (watched: BrowserContext) => {
                watched.on('console', (message) => {
                    if (message.text().includes('Content Security Policy')) {
                        violations.push(`${message.page()?.url()}: ${message.text()}`);
                    }
                });
            };
            watch(context);
            browser.on('context', watch);
            await use();
            browser.off('context', watch);
            expect(violations, 'Content Security Policy violations').toEqual([]);
        },
        { auto: true }
    ]
});
