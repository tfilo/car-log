import { e2eEnv } from '../playwright.config';
import { migrateDatabase } from '../test/migrate-database';

/** Brings the e2e database up to the latest migration before the suite runs. */
export default function globalSetup() {
    migrateDatabase(e2eEnv.DATABASE_URL);
}
