import { execFileSync } from 'node:child_process';
import type { TestProject } from 'vitest/node';
import { migrateDatabase } from './migrate-database';

/**
 * Runs once, before any test file: regenerates the Prisma client so it matches the schema however
 * Vitest was started, then brings the test database up to the latest migration.
 */
export default function setup(project: TestProject) {
    const databaseUrl = project.config.env.DATABASE_URL;
    if (!databaseUrl) {
        throw new Error('vitest.config.ts must set test.env.DATABASE_URL');
    }
    // Needs no database: prisma.config.ts tolerates a missing DATABASE_URL.
    execFileSync('npx', ['prisma', 'generate'], { stdio: 'pipe' });
    migrateDatabase(databaseUrl);
}
