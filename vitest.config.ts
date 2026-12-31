import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';
import { workerSource } from './scripts/worker-source.ts';

// Vitest runs against the `carlog_test` database from compose.yaml (override with TEST_DATABASE_URL).
const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://carlog:carlog@localhost:5432/carlog_test';

export default defineConfig({
    plugins: [workerSource()],
    resolve: {
        tsconfigPaths: true
    },
    test: {
        include: ['src/**/*.test.ts'],
        environment: 'node',
        // All test files share one database, so they must not run at the same time.
        fileParallelism: false,
        globalSetup: ['./test/global-setup.ts'],
        setupFiles: ['./test/setup.ts'],
        env: {
            DATABASE_URL: testDatabaseUrl,
            REGISTRATION_ENABLED: 'true',
            APP_URL: 'http://localhost:3000',
            SMTP_HOST: 'localhost',
            SMTP_PORT: '1025',
            // MailDev has no TLS.
            SMTP_REQUIRE_TLS: 'false',
            SMTP_FROM: 'Denník vozidla <noreply@localhost>',
            UPLOAD_DIR: join(tmpdir(), 'car-log-vitest-uploads'),
            PASSWORD_PEPPER: 'vitest-pepper-of-at-least-32-characters'
        }
    }
});
