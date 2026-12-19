import { describe, expect, it, vi } from 'vitest';
import { createInMemoryMailer } from '../../test/in-memory-mailer';
import { expectOneSucceeded, raceForUser } from '../../test/race';
import { createTestUser } from '../../test/test-user';
import { db } from '../db.server';
import { Role, UserState } from '../generated/prisma/client';
import type { Email } from '../mail/mailer.types';
import { AuthErrorCode } from './auth.errors';
import { checkPasswordResetToken, deleteLongExpiredPasswordLinks, requestPasswordReset, resetPassword } from './password-reset.server';
import { login, resolveSession } from './session.server';
import { ProfileErrorCode } from '../profile/profile.errors';
import { confirmEmailChange, requestEmailChange } from '../profile/profile.server';
import { disableUser } from '../users/users.server';

const NOW = '2026-12-08T10:00:00';
const APP_URL = 'https://car-log.example.com';
const OLD_PASSWORD = 'Abcdefghij12';
const NEW_PASSWORD = 'Zyxwvutsrq98';

function setup() {
    const mailer = createInMemoryMailer();
    return { mailer, deps: { mailer, appUrl: APP_URL } };
}

/** The reset link in an email, failing the test if the email is any other kind. */
function resetLink(email: Email | undefined): string {
    if (email?.template !== 'password-reset') {
        throw new Error(`Expected a password reset email, got ${JSON.stringify(email)}`);
    }
    return email.variables.link;
}

/**
 * Requests a reset link and waits until the email that is sent in the background reaches the mailer.
 * Returns that email.
 */
async function requestAndReceive(deps: ReturnType<typeof setup>['deps'], identifier: string, now = NOW) {
    const before = deps.mailer.sent.length;
    await requestPasswordReset(deps, { identifier }, now);
    await vi.waitFor(() => expect(deps.mailer.sent.length).toBeGreaterThan(before));
    return deps.mailer.sent.at(-1);
}

/** The token in an emailed reset link. */
function tokenOf(email: Email | undefined): string {
    return new URL(resetLink(email)).searchParams.get('token')!;
}

describe('requestPasswordReset', () => {
    it('emails the User a reset link when given their username', async () => {
        await createTestUser('jana', NOW);
        const { mailer, deps } = setup();

        await requestAndReceive(deps, 'jana');

        expect(mailer.sent).toHaveLength(1);
        expect(mailer.sent[0]).toMatchObject({
            to: 'jana@example.com',
            template: 'password-reset',
            variables: { username: 'jana', validHours: 1 }
        });
        expect(resetLink(mailer.sent[0])).toMatch(/^https:\/\/car-log\.example\.com\/reset-password\?token=[A-Za-z0-9_-]{43}$/);
    });

    it('accepts the email instead of the username, ignoring letter case, and emails the stored address', async () => {
        await createTestUser('jana', NOW);
        const { mailer, deps } = setup();

        await requestAndReceive(deps, 'Jana@Example.COM');

        expect(mailer.sent).toMatchObject([{ to: 'jana@example.com', template: 'password-reset' }]);
    });

    it.each([
        ['an unknown username', 'peter'],
        ['an unknown email', 'peter@example.com']
    ])('answers %s exactly as for a User, sending nothing and storing nothing', async (_, identifier) => {
        await createTestUser('jana', NOW);
        const { mailer, deps } = setup();

        await expect(requestPasswordReset(deps, { identifier }, NOW)).resolves.toBeUndefined();
        // Gives a wrongly started background send time to show up.
        await new Promise((resolve) => setTimeout(resolve, 100));

        expect(mailer.sent).toEqual([]);
        expect(await db.passwordResetToken.count()).toBe(0);
    });

    it.each([
        ['a Pending User', UserState.PENDING],
        ['a Disabled User', UserState.DISABLED]
    ])('answers %s exactly as for an unknown one, sending nothing and storing nothing', async (_, state) => {
        await createTestUser('jana', NOW, { state });
        const { mailer, deps } = setup();

        await expect(requestPasswordReset(deps, { identifier: 'jana' }, NOW)).resolves.toBeUndefined();
        await new Promise((resolve) => setTimeout(resolve, 100));

        expect(mailer.sent).toEqual([]);
        expect(await db.passwordResetToken.count()).toBe(0);
    });

    // Sending takes far longer than anything else here, so waiting for it would let the response time tell
    // whether a User exists. A failure is logged instead, since the answer must not reveal it either.
    it('answers without waiting for the email to be sent, and without failing when it cannot be sent', async () => {
        await createTestUser('jana', NOW);
        const stalled = { send: vi.fn(() => new Promise<void>(() => {})) };
        const failing = { send: vi.fn(() => Promise.reject(new Error('SMTP is down'))) };
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        await expect(requestPasswordReset({ mailer: stalled, appUrl: APP_URL }, { identifier: 'jana' }, NOW)).resolves.toBeUndefined();
        await expect(requestPasswordReset({ mailer: failing, appUrl: APP_URL }, { identifier: 'jana' }, NOW)).resolves.toBeUndefined();

        await vi.waitFor(() => expect(stalled.send).toHaveBeenCalledOnce());
        await vi.waitFor(() => expect(consoleError).toHaveBeenCalled());
        consoleError.mockRestore();
    });

    it('stores only a hash of the token', async () => {
        await createTestUser('jana', NOW);
        const { deps } = setup();

        const token = tokenOf(await requestAndReceive(deps, 'jana'));
        const [stored] = await db.passwordResetToken.findMany();
        expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
        expect(stored.tokenHash).not.toContain(token);
    });
});

/** Requests a reset link for jana at `now` and returns the link's token. */
async function requestedToken(now = NOW) {
    return tokenOf(await requestAndReceive(setup().deps, 'jana', now));
}

describe('checkPasswordResetToken', () => {
    it('names the User of a usable link, without using it up', async () => {
        await createTestUser('jana', NOW);
        const token = await requestedToken();

        await expect(checkPasswordResetToken(token, NOW)).resolves.toEqual({ username: 'jana' });
        await expect(checkPasswordResetToken(token, NOW)).resolves.toEqual({ username: 'jana' });
    });

    it('refuses an unknown, expired or used link, saying which', async () => {
        await createTestUser('jana', NOW);
        const expired = await requestedToken('2026-12-08T08:00:00');
        const used = await requestedToken();

        await expect(checkPasswordResetToken('not-a-token', NOW)).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_INVALID });
        await expect(checkPasswordResetToken(expired, NOW)).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_EXPIRED });
        await resetPassword({ token: used, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }, NOW);
        await expect(checkPasswordResetToken(used, NOW)).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_USED });
    });
});

describe('a link sent before the User stopped being Active', () => {
    it.each([
        ['Disabled', UserState.DISABLED, AuthErrorCode.USER_DISABLED],
        ['Pending', UserState.PENDING, AuthErrorCode.USER_PENDING]
    ])('is refused once the User is %s, and the password stays unchanged', async (_, state, code) => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const token = await requestedToken();
        await db.user.update({ where: { id: user.id }, data: { state } });

        await expect(checkPasswordResetToken(token, NOW)).rejects.toMatchObject({ code });
        await expect(resetPassword({ token, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }, NOW)).rejects.toMatchObject({
            code
        });

        expect(await db.passwordResetToken.count({ where: { usedAt: null } })).toBe(1);
        await db.user.update({ where: { id: user.id }, data: { state: UserState.ACTIVE } });
        await expect(login({ identifier: 'jana', password: OLD_PASSWORD }, NOW)).resolves.toBeDefined();
    });
});

describe('resetPassword', () => {
    function reset(token: string, now = NOW, password = NEW_PASSWORD) {
        return resetPassword({ token, password, passwordConfirmation: password }, now);
    }

    it('sets the new password, so the User logs in with it and no longer with the old one', async () => {
        await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const token = await requestedToken();

        await reset(token);

        await expect(login({ identifier: 'jana', password: NEW_PASSWORD }, NOW)).resolves.toBeDefined();
        await expect(login({ identifier: 'jana', password: OLD_PASSWORD }, NOW)).rejects.toMatchObject({
            code: AuthErrorCode.INVALID_CREDENTIALS
        });
    });

    it('records when the User set the new password', async () => {
        await createTestUser('jana', NOW, { neverSetPassword: true });
        const token = await requestedToken();

        await reset(token);

        const { passwordSetAt } = await db.user.findUniqueOrThrow({ where: { username: 'jana' } });
        expect(passwordSetAt).not.toBeNull();
    });

    it('works until 1 hour after it was requested, and not from then on', async () => {
        await createTestUser('jana', NOW);
        // Two links from the same moment; the expired one is tried first, because a successful reset uses up the other.
        const first = await requestedToken('2026-12-08T10:00:00');
        const second = await requestedToken('2026-12-08T10:00:00');

        await expect(reset(first, '2026-12-08T11:00:00')).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_EXPIRED });
        await expect(reset(second, '2026-12-08T10:59:59')).resolves.toBeUndefined();
    });

    it('works only once, keeping the password it set', async () => {
        await createTestUser('jana', NOW);
        const token = await requestedToken();
        await reset(token);

        await expect(reset(token, NOW, 'Another12345')).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_USED });

        await expect(login({ identifier: 'jana', password: NEW_PASSWORD }, NOW)).resolves.toBeDefined();
    });

    it('uses up every other link the User was sent, so an older email cannot change the password again', async () => {
        await createTestUser('jana', NOW);
        const older = await requestedToken();
        const newer = await requestedToken();

        await reset(newer);

        await expect(reset(older, NOW, 'Another12345')).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_USED });
    });

    it("ends every session of the User, and nobody else's", async () => {
        await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        await createTestUser('peter', NOW, { password: OLD_PASSWORD });
        const first = (await login({ identifier: 'jana', password: OLD_PASSWORD }, NOW)).token;
        const second = (await login({ identifier: 'jana', password: OLD_PASSWORD }, NOW)).token;
        const peters = (await login({ identifier: 'peter', password: OLD_PASSWORD }, NOW)).token;
        const token = await requestedToken();

        await reset(token);

        expect(await resolveSession(first, NOW)).toBeNull();
        expect(await resolveSession(second, NOW)).toBeNull();
        expect(await resolveSession(peters, NOW)).not.toBeNull();
    });

    it('cancels a pending email change, so its link no longer works', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);
        const verification = mailer.sent.find((email) => email.template === 'email-change-verification');
        if (verification?.template !== 'email-change-verification') {
            throw new Error(`Expected an email change verification email, got ${JSON.stringify(mailer.sent)}`);
        }
        const emailToken = new URL(verification.variables.link).searchParams.get('token')!;
        const token = await requestedToken();

        await reset(token);

        await expect(confirmEmailChange(emailToken, NOW)).rejects.toMatchObject({ code: ProfileErrorCode.EMAIL_TOKEN_INVALID });
    });

    it('refuses a token it never issued', async () => {
        await createTestUser('jana', NOW);
        await requestedToken();

        await expect(reset('not-a-token')).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_INVALID });
    });

    /** Which of the passwords log jana in. */
    async function workingPasswords(passwords: string[]) {
        const logins = await Promise.allSettled(passwords.map((password) => login({ identifier: 'jana', password }, NOW)));
        return passwords.filter((_, index) => logins[index].status === 'fulfilled');
    }

    it('lets only one of two simultaneous uses of one link through', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const token = await requestedToken();

        const outcomes = await raceForUser(user.id, [() => reset(token), () => reset(token, NOW, 'Another12345')]);

        expectOneSucceeded(outcomes, AuthErrorCode.RESET_TOKEN_USED);
        expect(await workingPasswords([OLD_PASSWORD, NEW_PASSWORD, 'Another12345'])).toHaveLength(1);
    });

    it('lets only one of two different links used at once through', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const first = await requestedToken();
        const second = await requestedToken();

        const outcomes = await raceForUser(user.id, [() => reset(first), () => reset(second, NOW, 'Another12345')]);

        expectOneSucceeded(outcomes, AuthErrorCode.RESET_TOKEN_USED);
        expect(await workingPasswords([OLD_PASSWORD, NEW_PASSWORD, 'Another12345'])).toHaveLength(1);
    });

    it('is refused when an Admin disables the User at the same moment, and keeps the password', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const token = await requestedToken();

        const [disabled, resetOutcome] = await raceForUser(user.id, [
            () => disableUser({ ...user, role: Role.ADMIN }, user.id, NOW),
            () => reset(token)
        ]);

        expect(disabled.status).toBe('fulfilled');
        expect(resetOutcome).toMatchObject({ reason: { code: AuthErrorCode.USER_DISABLED } });
        await db.user.update({ where: { id: user.id }, data: { state: UserState.ACTIVE } });
        expect(await workingPasswords([OLD_PASSWORD, NEW_PASSWORD])).toEqual([OLD_PASSWORD]);
    });
});

describe('deleteLongExpiredPasswordLinks', () => {
    // Reset links last 1 hour, so links requested at 10:00:00 and 10:00:01 expire at 11:00:00 and 11:00:01.
    const WEEK_AFTER_EXPIRY = '2026-12-15T11:00:00';

    it('keeps an expired link for 7 days, so opening it still says it expired, and deletes it from then on', async () => {
        await createTestUser('jana', NOW);
        await createTestUser('peter', NOW);
        const janas = tokenOf(await requestAndReceive(setup().deps, 'jana', '2026-12-08T10:00:00'));
        const peters = tokenOf(await requestAndReceive(setup().deps, 'peter', '2026-12-08T10:00:01'));

        expect(await deleteLongExpiredPasswordLinks('2026-12-15T10:59:59')).toBe(0);
        await expect(checkPasswordResetToken(janas, '2026-12-15T10:59:59')).rejects.toMatchObject({
            code: AuthErrorCode.RESET_TOKEN_EXPIRED
        });

        expect(await deleteLongExpiredPasswordLinks(WEEK_AFTER_EXPIRY)).toBe(1);

        await expect(checkPasswordResetToken(janas, WEEK_AFTER_EXPIRY)).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_INVALID });
        await expect(checkPasswordResetToken(peters, WEEK_AFTER_EXPIRY)).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_EXPIRED });
    });

    it('keeps a used link until 7 days after it expires, so opening it again still says it was used', async () => {
        await createTestUser('jana', NOW);
        const token = await requestedToken();
        await resetPassword({ token, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }, NOW);

        expect(await deleteLongExpiredPasswordLinks('2026-12-15T10:59:59')).toBe(0);
        await expect(checkPasswordResetToken(token, '2026-12-15T10:59:59')).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_USED });

        expect(await deleteLongExpiredPasswordLinks(WEEK_AFTER_EXPIRY)).toBe(1);
    });

    it('can run again, or at the same time, with nothing left to delete', async () => {
        await createTestUser('jana', NOW);
        await requestedToken();

        const counts = await Promise.all([
            deleteLongExpiredPasswordLinks(WEEK_AFTER_EXPIRY),
            deleteLongExpiredPasswordLinks(WEEK_AFTER_EXPIRY)
        ]);

        expect(counts[0] + counts[1]).toBe(1);
        expect(await deleteLongExpiredPasswordLinks(WEEK_AFTER_EXPIRY)).toBe(0);
    });
});
