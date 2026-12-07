import type { TestProject } from 'vitest/node';
import { migrateDatabase } from './migrate-database';

/** Brings the test database up to the latest migration once, before any test file runs. */
export default function setup(project: TestProject) {
    const databaseUrl = project.config.env.DATABASE_URL;
    if (!databaseUrl) {
        throw new Error('vitest.config.ts must set test.env.DATABASE_URL');
    }
    migrateDatabase(databaseUrl);
}
