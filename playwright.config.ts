import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Playwright runs against the built app on its own port, using the `carlog_e2e` database and MailDev from compose.yaml.
const port = 3100;
const baseURL = `http://localhost:${port}`;

export const e2eEnv = {
    DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgresql://carlog:carlog@localhost:5432/carlog_e2e',
    REGISTRATION_ENABLED: 'true',
    APP_URL: baseURL,
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    SMTP_USER: '',
    SMTP_PASSWORD: '',
    // MailDev has no TLS.
    SMTP_REQUIRE_TLS: 'false',
    SMTP_FROM: 'Denník vozidla <noreply@localhost>',
    UPLOAD_DIR: join(tmpdir(), 'car-log-e2e-uploads'),
    PASSWORD_PEPPER: 'e2e-pepper-of-at-least-32-characters',
    PORT: String(port)
};

export default defineConfig({
    testDir: './e2e',
    testMatch: '**/*.spec.ts',
    // Tests share one database and one MailDev inbox.
    fullyParallel: false,
    workers: 1,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    // In CI the HTML report is kept so the pipeline can upload it when a test fails.
    reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
    use: {
        baseURL,
        trace: 'retain-on-failure'
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
    webServer: {
        // Migrates here, not in globalSetup: Playwright starts the web server before globalSetup runs.
        // In CI it serves the build the pipeline already made, so the tested build is the shipped one.
        // Locally it rebuilds first, which overwrites .output.
        command: process.env.CI
            ? 'npx prisma migrate deploy && node .output/server/index.mjs'
            : 'npx prisma migrate deploy && npm run build && node .output/server/index.mjs',
        url: baseURL,
        env: e2eEnv,
        reuseExistingServer: false,
        timeout: 180_000
    }
});
