import { describe, expect, it } from 'vitest';
import { db } from './db.server';
import { Role, UserState } from './generated/prisma/client';
import { fromDbDateTime, toDbDateTime } from './date-time.server';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const NOW = '2026-12-07T18:30:00';

const newUser = {
    username: 'jana',
    email: 'jana@example.com',
    passwordHash: 'not-a-real-hash',
    createdAt: toDbDateTime(NOW),
    updatedAt: toDbDateTime(NOW)
};

describe('database', () => {
    it('writes a row and reads it back, with a uuidv7 primary key from PostgreSQL', async () => {
        const created = await db.user.create({ data: newUser });

        const found = await db.user.findUnique({ where: { id: created.id } });

        expect(found).toMatchObject({ username: 'jana', email: 'jana@example.com', role: Role.USER, state: UserState.PENDING });
        expect(found?.id).toMatch(UUID_V7);
    });

    it('starts every test with an empty database', async () => {
        // The previous test created the same user; a second insert succeeds only if the state was reset.
        await expect(db.user.create({ data: newUser })).resolves.toBeDefined();
        expect(await db.user.count()).toBe(1);
    });

    it('keeps usernames and emails unique regardless of letter case', async () => {
        await db.user.create({ data: newUser });

        await expect(db.user.create({ data: { ...newUser, email: 'other@example.com', username: 'JANA' } })).rejects.toThrow(
            /Unique constraint/
        );
        await expect(db.user.create({ data: { ...newUser, username: 'other', email: 'Jana@Example.COM' } })).rejects.toThrow(
            /Unique constraint/
        );
    });

    // ADR-0001: a date and time is stored exactly as typed, with no time zone applied anywhere.
    // 2026-03-29T02:30:00 does not exist in Europe/Bratislava (clocks jump 02:00 → 03:00), so any time zone shift would show.
    it('stores a date and time exactly as typed and reads it back unchanged', async () => {
        const typed = '2026-03-29T02:30:00';
        const created = await db.user.create({ data: { ...newUser, createdAt: toDbDateTime(typed), updatedAt: toDbDateTime(typed) } });

        const found = await db.user.findUniqueOrThrow({ where: { id: created.id } });
        const [stored] = await db.$queryRaw<{ createdAt: string }[]>`SELECT "createdAt"::text AS "createdAt" FROM "User"`;

        expect(fromDbDateTime(found.createdAt)).toBe(typed);
        expect(stored.createdAt).toBe('2026-03-29 02:30:00');
    });
});
