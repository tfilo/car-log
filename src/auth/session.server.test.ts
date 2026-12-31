import { argon2 } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createInMemoryMailer } from '../../test/in-memory-mailer';
import { expectSucceededOrRefused, raceForUser } from '../../test/race';
import { createTestUser, createTestUserWithFormerHash } from '../../test/test-user';
import { toDbDateTime } from '../date-time.server';
import { db } from '../db.server';
import { Role, UserState } from '../generated/prisma/client';
import { changePassword, checkEmailChangeToken, requestEmailChange } from '../profile/profile.server';
import { disableUser, enableUser } from '../users/users.server';
import { AuthErrorCode } from './auth.errors';
import { hasCurrentParameters, verifyPassword } from './password.server';
import { checkPasswordResetToken, resetPassword, sendPasswordLink } from './password-reset.server';
import { deleteExpiredSessions, login, logout, resolveSession } from './session.server';
import { hashToken } from './token.server';

// The real argon2, observed: how much work a login does is what its timing depends on.
vi.mock('node:crypto', async (importOriginal) => {
    const crypto = await importOriginal<typeof import('node:crypto')>();
    return { ...crypto, argon2: vi.fn(crypto.argon2) };
});

const NOW = '2026-12-08T10:00:00';
const PASSWORD = 'Abcdefghij12';
const NEW_PASSWORD = 'Zyxwvutsrq98';

/** Which side of an overlap comes first, for `raceForUser` calls that list the change before the login. */
const orders = [
    { order: 'the change comes first', lastFirst: false },
    { order: 'the login comes first', lastFirst: true }
];

/** The token of the link in an email. */
const tokenIn = (variables: object) => new URL((variables as { link: string }).link).searchParams.get('token')!;

describe('login', () => {
    it('starts a session for a username and password, which then identifies the User', async () => {
        const user = await createTestUser('jana', NOW, { password: PASSWORD, role: Role.ADMIN });

        const { token } = await login({ identifier: 'jana', password: PASSWORD }, NOW);

        const session = await resolveSession(token, NOW);
        expect(session?.user).toEqual({ id: user.id, username: 'jana', email: 'jana@example.com', role: Role.ADMIN });
    });

    it('accepts the email instead of the username, ignoring letter case', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });

        const { token } = await login({ identifier: 'Jana@Example.COM', password: PASSWORD }, NOW);

        expect((await resolveSession(token, NOW))?.user.username).toBe('jana');
    });

    it.each([
        ['a wrong password', 'jana', 'Abcdefghij13'],
        ['an unknown username', 'peter', PASSWORD],
        ['an unknown email', 'peter@example.com', PASSWORD]
    ])('refuses %s with one message that does not say which part is wrong', async (_, identifier, password) => {
        await createTestUser('jana', NOW, { password: PASSWORD });

        await expect(login({ identifier, password }, NOW)).rejects.toMatchObject({ code: AuthErrorCode.INVALID_CREDENTIALS });
    });

    it.each([
        [UserState.PENDING, AuthErrorCode.USER_PENDING],
        [UserState.DISABLED, AuthErrorCode.USER_DISABLED]
    ])('refuses a %s User with the right password, saying why', async (state, code) => {
        await createTestUser('jana', NOW, { state, password: PASSWORD });

        await expect(login({ identifier: 'jana', password: PASSWORD }, NOW)).rejects.toMatchObject({ code });
        await expect(login({ identifier: 'jana', password: 'Abcdefghij13' }, NOW)).rejects.toMatchObject({
            code: AuthErrorCode.INVALID_CREDENTIALS
        });
        expect(await db.session.count()).toBe(0);
    });

    it('stores only a hash of the session token', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });

        const { token } = await login({ identifier: 'jana', password: PASSWORD }, NOW);

        const [stored] = await db.session.findMany();
        expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
        expect(stored.tokenHash).not.toContain(token);
    });
});

describe('login at the same moment as a change that logs the User out', () => {
    const logIn = () => login({ identifier: 'jana', password: PASSWORD }, NOW);

    it.each(orders)('leaves no session when an Admin disables the User and $order', async ({ lastFirst }) => {
        const user = await createTestUser('jana', NOW, { password: PASSWORD });
        const admin = await createTestUser('peter', NOW, { role: Role.ADMIN });

        const [disabled, loggedIn] = await raceForUser(user.id, [() => disableUser(admin, user.id, NOW), logIn], { lastFirst });

        expect(disabled.status).toBe('fulfilled');
        expectSucceededOrRefused(loggedIn, AuthErrorCode.USER_DISABLED);
        // A session left behind would work again now.
        await enableUser(admin, user.id, NOW);
        expect(await db.session.count()).toBe(0);
    });

    it.each(orders)('leaves no session of the old password when the User changes it and $order', async ({ lastFirst }) => {
        const user = await createTestUser('jana', NOW, { password: PASSWORD });
        const change = { currentPassword: PASSWORD, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD };

        const [changed, loggedIn] = await raceForUser(user.id, [() => changePassword(user, 'own-session', change, NOW), logIn], {
            lastFirst
        });

        expect(changed.status).toBe('fulfilled');
        expectSucceededOrRefused(loggedIn, AuthErrorCode.INVALID_CREDENTIALS);
        expect(await db.session.count()).toBe(0);
    });

    it.each(orders)('leaves no session of the old password when it is reset from a link and $order', async ({ lastFirst }) => {
        const user = await createTestUser('jana', NOW, { password: PASSWORD });
        const mailer = createInMemoryMailer();
        await sendPasswordLink({ mailer, appUrl: 'https://car-log.example.com' }, user.id, 'password-reset', NOW);
        const [email] = mailer.sent;
        const token = tokenIn(email.variables);
        const reset = { token, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD };

        const [changed, loggedIn] = await raceForUser(user.id, [() => resetPassword(reset, NOW), logIn], { lastFirst });

        expect(changed.status).toBe('fulfilled');
        expectSucceededOrRefused(loggedIn, AuthErrorCode.INVALID_CREDENTIALS);
        expect(await db.session.count()).toBe(0);
    });
});

describe('login after the Argon2 parameters have changed', () => {
    const LATER = '2026-12-08T11:00:00';
    const APP_URL = 'https://car-log.example.com';
    const NEW_EMAIL = 'jana.nova@example.com';
    const logIn = (password = PASSWORD) => login({ identifier: 'jana', password }, LATER);
    const storedUser = () => db.user.findUniqueOrThrow({ where: { username: 'jana' } });

    /** The parameters of every Argon2 hash a refused login computes. */
    async function workOfRefusedLogin(identifier: string) {
        vi.mocked(argon2).mockClear();
        await expect(login({ identifier, password: 'Abcdefghij13' }, NOW)).rejects.toMatchObject({
            code: AuthErrorCode.INVALID_CREDENTIALS
        });
        return vi
            .mocked(argon2)
            .mock.calls.map(([, { memory, passes, parallelism, tagLength }]) => ({ memory, passes, parallelism, tagLength }));
    }

    it('stores a hash with the current parameters, and the same password still works', async () => {
        await createTestUserWithFormerHash('jana', NOW, { password: PASSWORD });
        expect(hasCurrentParameters((await storedUser()).passwordHash)).toBe(false);

        await logIn();

        const { passwordHash } = await storedUser();
        expect(hasCurrentParameters(passwordHash)).toBe(true);
        expect(await verifyPassword(PASSWORD, passwordHash)).toBe(true);
        await expect(logIn()).resolves.toBeDefined();
    });

    it('keeps the stored hash when it already has the current parameters', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        const before = await storedUser();
        vi.mocked(argon2).mockClear();

        await logIn();

        expect(await storedUser()).toEqual(before);
        // Only the check of the password: no hash is made in vain.
        expect(argon2).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['the password is wrong', UserState.ACTIVE, 'Abcdefghij13', AuthErrorCode.INVALID_CREDENTIALS],
        ['the User is Pending', UserState.PENDING, PASSWORD, AuthErrorCode.USER_PENDING],
        ['the User is Disabled', UserState.DISABLED, PASSWORD, AuthErrorCode.USER_DISABLED]
    ])('keeps the stored hash when %s', async (_, state, password, code) => {
        await createTestUserWithFormerHash('jana', NOW, { state, password: PASSWORD });
        const before = await storedUser();

        await expect(logIn(password)).rejects.toMatchObject({ code });

        expect(await storedUser()).toEqual(before);
    });

    it('keeps other sessions, password links, a pending email change and everything else about the User', async () => {
        const user = await createTestUserWithFormerHash('jana', NOW, { password: PASSWORD });
        await db.session.create({
            data: {
                tokenHash: hashToken('other-session'),
                userId: user.id,
                expiresAt: toDbDateTime('2027-01-07T10:00:00'),
                lastUsedAt: toDbDateTime(NOW),
                createdAt: toDbDateTime(NOW)
            }
        });
        const mailer = createInMemoryMailer();
        const deps = { mailer, appUrl: APP_URL };
        await requestEmailChange(deps, user, { email: NEW_EMAIL, currentPassword: PASSWORD }, NOW);
        await sendPasswordLink(deps, user.id, 'password-reset', LATER);
        const before = await storedUser();

        await logIn();

        const after = await storedUser();
        expect(after.passwordHash).not.toBe(before.passwordHash);
        expect(after).toEqual({ ...before, passwordHash: after.passwordHash });
        expect(await resolveSession('other-session', LATER)).not.toBeNull();
        const emailChange = mailer.sent.find(({ template }) => template === 'email-change-verification')!;
        await expect(checkEmailChangeToken(tokenIn(emailChange.variables), LATER)).resolves.toEqual({ email: NEW_EMAIL });
        const passwordLink = mailer.sent.find(({ template }) => template === 'password-reset')!;
        await expect(checkPasswordResetToken(tokenIn(passwordLink.variables), LATER)).resolves.toEqual({ username: 'jana' });
    });

    it('lets two simultaneous logins in while the hash is renewed', async () => {
        const user = await createTestUserWithFormerHash('jana', NOW, { password: PASSWORD });
        const outcomes = await raceForUser(user.id, [() => logIn(), () => logIn()]);

        expect(outcomes.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
        expect(await db.session.count()).toBe(2);
        expect(hasCurrentParameters((await storedUser()).passwordHash)).toBe(true);
    });

    it.each(orders)(
        'leaves only the new password working when the User changes it at the same moment and $order',
        async ({ lastFirst }) => {
            const user = await createTestUserWithFormerHash('jana', NOW, { password: PASSWORD });
            const change = { currentPassword: PASSWORD, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD };

            const [changed, loggedIn] = await raceForUser(
                user.id,
                [() => changePassword(user, 'own-session', change, LATER), () => logIn()],
                { lastFirst }
            );

            expect(changed).toMatchObject({ status: 'fulfilled' });
            expectSucceededOrRefused(loggedIn, AuthErrorCode.INVALID_CREDENTIALS);
            expect(await db.session.count()).toBe(0);
            await expect(logIn(NEW_PASSWORD)).resolves.toBeDefined();
            await expect(logIn(PASSWORD)).rejects.toMatchObject({ code: AuthErrorCode.INVALID_CREDENTIALS });
        }
    );

    it('does not refuse an email change asked for with the right password while the hash is renewed', async () => {
        const user = await createTestUserWithFormerHash('jana', NOW, { password: PASSWORD });
        const mailer = createInMemoryMailer();
        const requestChange = () =>
            requestEmailChange({ mailer, appUrl: APP_URL }, user, { email: NEW_EMAIL, currentPassword: PASSWORD }, LATER);

        const outcomes = await raceForUser(user.id, [() => logIn(), requestChange]);

        expect(outcomes.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
        // Asked for once, though the transaction ran twice: one email to each address and one waiting change.
        expect(mailer.sent).toHaveLength(2);
        expect(await db.emailVerificationToken.count()).toBe(1);
    });

    it('does the same Argon2 work for a wrong password as for an unknown username once the hash is renewed', async () => {
        await createTestUserWithFormerHash('jana', NOW, { password: PASSWORD });
        // The first unknown username also makes the dummy hash, once per server start.
        await workOfRefusedLogin('peter');
        const workForUnknown = await workOfRefusedLogin('peter');
        expect(workForUnknown).toHaveLength(1);
        expect(await workOfRefusedLogin('jana')).not.toEqual(workForUnknown);

        await logIn();

        expect(await workOfRefusedLogin('jana')).toEqual(workForUnknown);
    });
});

describe('resolveSession', () => {
    async function loggedIn(now = NOW) {
        await createTestUser('jana', NOW, { password: PASSWORD });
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
        await createTestUser('jana', NOW, { password: PASSWORD });
        const first = (await login({ identifier: 'jana', password: PASSWORD }, NOW)).token;
        const second = (await login({ identifier: 'jana', password: PASSWORD }, NOW)).token;

        await logout(first);

        expect(await resolveSession(first, NOW)).toBeNull();
        expect(await resolveSession(second, NOW)).not.toBeNull();
    });
});

describe('deleteExpiredSessions', () => {
    it('deletes a session from its expiresAt on, without its cookie, and keeps one that expires a second later', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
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
        await createTestUser('jana', NOW, { password: PASSWORD });
        await login({ identifier: 'jana', password: PASSWORD }, NOW);

        const counts = await Promise.all([deleteExpiredSessions('2027-01-07T10:00:00'), deleteExpiredSessions('2027-01-07T10:00:00')]);

        expect(counts[0] + counts[1]).toBe(1);
        expect(await deleteExpiredSessions('2027-01-07T10:00:00')).toBe(0);
    });
});
