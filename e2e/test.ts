import { expect, test as base } from '@playwright/test';

/** Playwright's `test`, which also fails when a page of the test's browser context violated its Content Security Policy. */
export const test = base.extend<{ cspViolations: void }>({
    cspViolations: [
        async ({ context }, use) => {
            const violations: string[] = [];
            // Chromium reports each violation in the console, as "… violates the following Content Security Policy directive …".
            context.on('console', (message) => {
                if (message.text().includes('Content Security Policy')) {
                    violations.push(`${message.page()?.url()}: ${message.text()}`);
                }
            });
            await use();
            expect(violations, 'Content Security Policy violations').toEqual([]);
        },
        { auto: true }
    ]
});
