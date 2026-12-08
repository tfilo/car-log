import type { TestProject } from 'vitest/node';
import { generatePrismaClient } from './generate-prisma-client';
import { migrateDatabase } from './migrate-database';

/**
 * Runs once, before any test file: regenerates the Prisma client so it matches the schema however
 * Vitest was started, then brings the test database up to the latest migration.
 */
export default function setup(project: TestProject) {
    generatePrismaClient();
    const databaseUrl = project.config.env.DATABASE_URL;
    if (!databaseUrl) {
        throw new Error('vitest.config.ts must set test.env.DATABASE_URL');
    }
    migrateDatabase(databaseUrl);
}
