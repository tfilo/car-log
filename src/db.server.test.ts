import { describe, expect, it } from 'vitest';
import { db } from './db.server';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const newUser = { username: 'jana', email: 'jana@example.com', passwordHash: 'not-a-real-hash' };

describe('database', () => {
    it('writes a row and reads it back, with a uuidv7 primary key from PostgreSQL', async () => {
        const created = await db.user.create({ data: newUser });

        const found = await db.user.findUnique({ where: { id: created.id } });

        expect(found).toMatchObject({ username: 'jana', email: 'jana@example.com', role: 'USER', state: 'PENDING' });
        expect(found?.id).toMatch(UUID_V7);
    });

    it('starts every test with an empty database', async () => {
        // The previous test created the same user; a second insert succeeds only if the state was reset.
        await expect(db.user.create({ data: newUser })).resolves.toBeDefined();
        expect(await db.user.count()).toBe(1);
    });
});
