import { describe, expect, it } from 'vitest';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Role, UserState } from '../generated/prisma/client';
import { AuthErrorCode } from './auth.errors';
import { hashPassword } from './password.server';
import { deleteExpiredSessions, login, logout, resolveSession } from './session.server';

const NOW = '2026-12-08T10:00:00';
const PASSWORD = 'Abcdefghij12';

async function createUser({ username = 'jana', email = 'jana@example.com', state = UserState.ACTIVE as UserState } = {}) {
    return db.user.create({
        data: {
            username,
            email,
            passwordHash: await hashPassword(PASSWORD),
            role: Role.ADMIN,
            state,
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        }
    });
}

describe('login', () => {
    it('starts a session for a username and password, which then identifies the User', async () => {
        const user = await createUser();

        const { token } = await login({ identifier: 'jana', password: PASSWORD }, NOW);

        const session = await resolveSession(token, NOW);
        expect(session?.user).toEqual({ id: user.id, username: 'jana', email: 'jana@example.com', role: Role.ADMIN });
    });

    it('accepts the email instead of the username, ignoring letter case', async () => {
        await createUser();

        const { token } = await login({ identifier: 'Jana@Example.COM', password: PASSWORD }, NOW);

        expect((await resolveSession(token, NOW))?.user.username).toBe('jana');
    });

    it.each([
        ['a wrong password', 'jana', 'Abcdefghij13'],
        ['an unknown username', 'peter', PASSWORD],
        ['an unknown email', 'peter@example.com', PASSWORD]
    ])('refuses %s with one message that does not say which part is wrong', async (_, identifier, password) => {
        await createUser();

        await expect(login({ identifier, password }, NOW)).rejects.toMatchObject({ code: AuthErrorCode.INVALID_CREDENTIALS });
    });

    it.each([
        [UserState.PENDING, AuthErrorCode.USER_PENDING],
        [UserState.DISABLED, AuthErrorCode.USER_DISABLED]
    ])('refuses a %s User with the right password, saying why', async (state, code) => {
        await createUser({ state });

        await expect(login({ identifier: 'jana', password: PASSWORD }, NOW)).rejects.toMatchObject({ code });
        await expect(login({ identifier: 'jana', password: 'Abcdefghij13' }, NOW)).rejects.toMatchObject({
            code: AuthErrorCode.INVALID_CREDENTIALS
        });
        expect(await db.session.count()).toBe(0);
    });

    it('stores only a hash of the session token', async () => {
        await createUser();

        const { token } = await login({ identifier: 'jana', password: PASSWORD }, NOW);

        const [stored] = await db.session.findMany();
        expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
        expect(stored.tokenHash).not.toContain(token);
    });
});

describe('resolveSession', () => {
    async function loggedIn(now = NOW) {
        await createUser();
        return (await login({ identifier: 'jana', password: PASSWORD }, now)).token;
    }

    it('keeps a session for 30 days after login, and not from then on', async () => {
        // Two sessions from the same moment, because resolving one also extends it.
        const first = await loggedIn('2026-12-08T10:00:00');
        const second = (await login({ identifier: 'jana', password: PASSWORD }, '2026-12-08T10:00:00')).token;

        expect(await resolveSession(first, '2027-01-07T09:59:59')).not.toBeNull();
        expect(await resolveSession(second, '2027-01-07T10:00:00')).toBeNull();
    });

    it('extends the session to 30 days from each use', async () => {
        const token = await loggedIn('2026-12-08T10:00:00');

        const used = await resolveSession(token, '2026-12-28T10:00:00');

        expect(used?.expiresAt).toBe('2027-01-27T10:00:00');
        expect(await resolveSession(token, '2027-01-27T09:59:59')).not.toBeNull();
    });

    it('deletes an expired session, so it cannot be used again', async () => {
        const token = await loggedIn('2026-12-08T10:00:00');

        expect(await resolveSession(token, '2027-01-07T10:00:00')).toBeNull();

        expect(await db.session.count()).toBe(0);
        expect(await resolveSession(token, '2026-12-09T10:00:00')).toBeNull();
    });

    it('ignores a token it never issued', async () => {
        await loggedIn();

        expect(await resolveSession('not-a-token', NOW)).toBeNull();
    });

    it('stops working when the User is no longer Active', async () => {
        const token = await loggedIn();

        await db.user.update({ where: { username: 'jana' }, data: { state: UserState.DISABLED } });

        expect(await resolveSession(token, NOW)).toBeNull();
    });
});

describe('logout', () => {
    it('ends only the session it is given', async () => {
        await createUser();
        const first = (await login({ identifier: 'jana', password: PASSWORD }, NOW)).token;
        const second = (await login({ identifier: 'jana', password: PASSWORD }, NOW)).token;

        await logout(first);

        expect(await resolveSession(first, NOW)).toBeNull();
        expect(await resolveSession(second, NOW)).not.toBeNull();
    });
});

describe('deleteExpiredSessions', () => {
    it('deletes a session from its expiresAt on, without its cookie, and keeps one that expires a second later', async () => {
        await createUser();
        // Both sessions last 30 days, so they expire at 2027-01-07T10:00:00 and 10:00:01.
        const expiring = (await login({ identifier: 'jana', password: PASSWORD }, '2026-12-08T10:00:00')).token;
        const valid = (await login({ identifier: 'jana', password: PASSWORD }, '2026-12-08T10:00:01')).token;

        expect(await deleteExpiredSessions('2027-01-07T09:59:59')).toBe(0);
        expect(await db.session.count()).toBe(2);

        expect(await deleteExpiredSessions('2027-01-07T10:00:00')).toBe(1);

        expect(await db.session.count()).toBe(1);
        expect(await resolveSession(expiring, '2026-12-09T10:00:00')).toBeNull();
        expect(await resolveSession(valid, '2027-01-07T10:00:00')).not.toBeNull();
    });

    it('can run again, or at the same time, with nothing left to delete', async () => {
        await createUser();
        await login({ identifier: 'jana', password: PASSWORD }, NOW);

        const counts = await Promise.all([deleteExpiredSessions('2027-01-07T10:00:00'), deleteExpiredSessions('2027-01-07T10:00:00')]);

        expect(counts[0] + counts[1]).toBe(1);
        expect(await deleteExpiredSessions('2027-01-07T10:00:00')).toBe(0);
    });
});
