import { afterAll, beforeEach } from 'vitest';
import { db } from '../src/db.server';
import { resetDatabase } from './reset-database';

beforeEach(async () => {
    await resetDatabase(db);
});

afterAll(async () => {
    await db.$disconnect();
});
