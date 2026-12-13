import { rm } from 'node:fs/promises';
import { afterAll, beforeEach } from 'vitest';
import { getEnv } from '../src/config/env.server';
import { db } from '../src/db.server';
import { resetDatabase } from './reset-database';

beforeEach(async () => {
    await resetDatabase(db);
    // UPLOAD_DIR is a temporary folder (vitest.config.ts): each test starts with no stored pictures.
    await rm(getEnv().uploadDir, { recursive: true, force: true });
});

afterAll(async () => {
    await db.$disconnect();
});
