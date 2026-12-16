import { describe, expect, it } from 'vitest';
import { createInMemoryMailer } from '../../test/in-memory-mailer';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { EmailVerificationPurpose, Role, UserState } from '../generated/prisma/client';
import type { Email } from '../mail/mailer.types';
import { createLinkToken } from '../auth/link-token.server';
import { AuthErrorCode } from '../auth/auth.errors';
import type { SessionUser } from '../auth/auth.types';
import { hashPassword } from '../auth/password.server';
import { login, resolveSession } from '../auth/session.server';
import { ProfileErrorCode } from './profile.errors';
import { changePassword, changeUsername, checkEmailChangeToken, confirmEmailChange, requestEmailChange } from './profile.server';

const NOW = '2026-12-08T10:00:00';
const LATER = '2026-12-08T11:00:00';
const APP_URL = 'https://car-log.example.com';
const OLD_PASSWORD = 'Abcdefghij12';
const NEW_PASSWORD = 'Zyxwvutsrq98';

async function createUser({ username = 'jana', email = 'jana@example.com' } = {}): Promise<SessionUser> {
    return db.user.create({
        data: {
            username,
            email,
            passwordHash: await hashPassword(OLD_PASSWORD),
            passwordSetAt: toDbDateTime(NOW),
            role: Role.USER,
            state: UserState.ACTIVE,
            createdAt: toDbDateTime(NOW),
            updatedAt: toDbDateTime(NOW)
        },
        select: { id: true, username: true, email: true, role: true }
    });
}

/** Logs the User in and returns the session cookie's token. */
async function logIn(identifier: string, password = OLD_PASSWORD): Promise<string> {
    return (await login({ identifier, password }, NOW)).token;
}

describe('changePassword', () => {
    it('sets the new password, so only it logs in afterwards', async () => {
        const user = await createUser();
        const session = await logIn('jana');

        await changePassword(
            user,
            session,
            { currentPassword: OLD_PASSWORD, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD },
            LATER
        );

        await expect(login({ identifier: 'jana', password: NEW_PASSWORD }, LATER)).resolves.toBeDefined();
        await expect(login({ identifier: 'jana', password: OLD_PASSWORD }, LATER)).rejects.toMatchObject({
            code: AuthErrorCode.INVALID_CREDENTIALS
        });
    });

    it('ends every other session of the User but keeps the one that changed it', async () => {
        const user = await createUser();
        const current = await logIn('jana');
        const other = await logIn('jana@example.com');
        const someoneElse = await logIn((await createUser({ username: 'peter', email: 'peter@example.com' })).username);

        await changePassword(
            user,
            current,
            { currentPassword: OLD_PASSWORD, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD },
            LATER
        );

        expect(await resolveSession(current, LATER)).not.toBeNull();
        expect(await resolveSession(other, LATER)).toBeNull();
        expect(await resolveSession(someoneElse, LATER)).not.toBeNull();
    });

    it('cancels a pending email change, so its link no longer works', async () => {
        const user = await createUser();
        const session = await logIn('jana');
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);

        await changePassword(
            user,
            session,
            { currentPassword: OLD_PASSWORD, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD },
            LATER
        );

        await expect(confirmEmailChange(tokenOf(mailer.sent), LATER)).rejects.toMatchObject({ code: ProfileErrorCode.EMAIL_TOKEN_INVALID });
    });

    it('refuses a wrong current password and keeps the password and the sessions', async () => {
        const user = await createUser();
        const current = await logIn('jana');
        const other = await logIn('jana');

        await expect(
            changePassword(
                user,
                current,
                { currentPassword: 'Wrongpassword1', password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD },
                LATER
            )
        ).rejects.toMatchObject({ code: ProfileErrorCode.WRONG_PASSWORD });

        await expect(login({ identifier: 'jana', password: OLD_PASSWORD }, LATER)).resolves.toBeDefined();
        expect(await resolveSession(other, LATER)).not.toBeNull();
    });
});

describe('changeUsername', () => {
    it('renames the User, so they log in with the new username', async () => {
        const user = await createUser();

        await changeUsername(user, { username: 'jana.novakova' }, LATER);

        await expect(login({ identifier: 'jana.novakova', password: OLD_PASSWORD }, LATER)).resolves.toBeDefined();
        await expect(login({ identifier: 'jana', password: OLD_PASSWORD }, LATER)).rejects.toMatchObject({
            code: AuthErrorCode.INVALID_CREDENTIALS
        });
    });

    it('refuses a username another User has, even in a different letter case', async () => {
        const user = await createUser();
        await createUser({ username: 'peter', email: 'peter@example.com' });

        await expect(changeUsername(user, { username: 'PETER' }, LATER)).rejects.toMatchObject({ code: ProfileErrorCode.USERNAME_TAKEN });
        await expect(login({ identifier: 'jana', password: OLD_PASSWORD }, LATER)).resolves.toBeDefined();
    });

    it('accepts the username the User already has', async () => {
        const user = await createUser();

        await expect(changeUsername(user, { username: 'jana' }, LATER)).resolves.toBeUndefined();
    });

    it('refuses a User who no longer exists', async () => {
        const user = await createUser();
        await db.user.delete({ where: { id: user.id } });

        await expect(changeUsername(user, { username: 'jana2' }, LATER)).rejects.toMatchObject({ code: ProfileErrorCode.UNAUTHENTICATED });
    });
});

function setup() {
    const mailer = createInMemoryMailer();
    return { mailer, deps: { mailer, appUrl: APP_URL } };
}

/**
 * The token in an email change verification email: the first one sent, or the `nthVerification`-th counting from 0.
 * Other emails are skipped. Fails the test if there is no such email.
 */
function tokenOf(sent: Email[], nthVerification = 0): string {
    const email = sent.filter((email) => email.template === 'email-change-verification')[nthVerification];
    if (email?.template !== 'email-change-verification') {
        throw new Error(`Expected email change verification email ${nthVerification}, got ${JSON.stringify(sent)}`);
    }
    return new URL(email.variables.link).searchParams.get('token')!;
}

/** Whether the User's email is now `email`: whether it, and the password, log them in. */
async function logsInWith(email: string): Promise<boolean> {
    return login({ identifier: email, password: OLD_PASSWORD }, LATER).then(
        () => true,
        () => false
    );
}

describe('requestEmailChange', () => {
    it('emails a single-use verification link, valid for 24 hours, to the new address and keeps the old email until it is used', async () => {
        const user = await createUser();
        const { mailer, deps } = setup();

        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);

        const verification = mailer.sent.find((email) => email.to === 'jana.nova@example.com');
        expect(verification).toMatchObject({
            template: 'email-change-verification',
            variables: { username: 'jana', validHours: 24 }
        });
        expect(verification?.variables).toMatchObject({
            link: expect.stringMatching(/^https:\/\/car-log\.example\.com\/verify-email\?token=[A-Za-z0-9_-]{43}$/)
        });
        expect(await logsInWith('jana@example.com')).toBe(true);
        expect(await logsInWith('jana.nova@example.com')).toBe(false);
    });

    it('tells the current address which address the change was asked for, so its owner can stop it', async () => {
        const user = await createUser();
        const { mailer, deps } = setup();

        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);

        expect(mailer.sent).toHaveLength(2);
        expect(mailer.sent).toContainEqual({
            to: 'jana@example.com',
            template: 'email-change-requested',
            variables: { username: 'jana', newEmail: 'jana.nova@example.com' }
        });
    });

    it('refuses a wrong current password and sends nothing', async () => {
        const user = await createUser();
        const { mailer, deps } = setup();

        await expect(
            requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: 'Wrongpassword1' }, NOW)
        ).rejects.toMatchObject({ code: ProfileErrorCode.WRONG_PASSWORD });
        expect(mailer.sent).toHaveLength(0);
    });

    it('refuses an email another User has, even in a different letter case, and sends nothing', async () => {
        const user = await createUser();
        await createUser({ username: 'peter', email: 'peter@example.com' });
        const { mailer, deps } = setup();

        await expect(
            requestEmailChange(deps, user, { email: 'Peter@Example.com', currentPassword: OLD_PASSWORD }, NOW)
        ).rejects.toMatchObject({
            code: ProfileErrorCode.EMAIL_TAKEN
        });
        expect(mailer.sent).toHaveLength(0);
    });

    it('refuses the email the User already has', async () => {
        const user = await createUser();
        const { mailer, deps } = setup();

        await expect(
            requestEmailChange(deps, user, { email: 'jana@example.com', currentPassword: OLD_PASSWORD }, NOW)
        ).rejects.toMatchObject({
            code: ProfileErrorCode.EMAIL_UNCHANGED
        });
        expect(mailer.sent).toHaveLength(0);
    });

    it("accepts the User's own email in a different letter case", async () => {
        const user = await createUser();
        const { mailer, deps } = setup();

        await requestEmailChange(deps, user, { email: 'Jana@Example.com', currentPassword: OLD_PASSWORD }, NOW);
        await confirmEmailChange(tokenOf(mailer.sent), LATER);

        expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe('Jana@Example.com');
    });

    it('refuses a User who no longer exists', async () => {
        const user = await createUser();
        await db.user.delete({ where: { id: user.id } });
        const { mailer, deps } = setup();

        await expect(
            requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW)
        ).rejects.toMatchObject({
            code: ProfileErrorCode.UNAUTHENTICATED
        });
        expect(mailer.sent).toHaveLength(0);
    });
});

describe('confirmEmailChange', () => {
    it('changes the email to the verified address', async () => {
        const user = await createUser();
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);

        await confirmEmailChange(tokenOf(mailer.sent), LATER);

        expect(await logsInWith('jana.nova@example.com')).toBe(true);
        expect(await logsInWith('jana@example.com')).toBe(false);
    });

    it('works only once', async () => {
        const user = await createUser();
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);
        const token = tokenOf(mailer.sent);
        await confirmEmailChange(token, LATER);

        await expect(confirmEmailChange(token, LATER)).rejects.toMatchObject({ code: ProfileErrorCode.EMAIL_TOKEN_USED });
    });

    it('refuses a link 24 hours after it was sent', async () => {
        const user = await createUser();
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);
        const token = tokenOf(mailer.sent);

        await expect(checkEmailChangeToken(token, '2026-12-09T09:59:59')).resolves.toEqual({ email: 'jana.nova@example.com' });
        await expect(confirmEmailChange(token, '2026-12-09T10:00:00')).rejects.toMatchObject({
            code: ProfileErrorCode.EMAIL_TOKEN_EXPIRED
        });
        expect(await logsInWith('jana@example.com')).toBe(true);
    });

    it('refuses a made-up token and a Registration token', async () => {
        await createUser();
        const { tokenHash, link } = createLinkToken(APP_URL, '/register/verify');
        const registrationToken = new URL(link).searchParams.get('token')!;
        await db.emailVerificationToken.create({
            data: {
                tokenHash,
                email: 'new@example.com',
                purpose: EmailVerificationPurpose.REGISTRATION,
                expiresAt: toDbDateTime(LATER),
                createdAt: toDbDateTime(NOW)
            }
        });

        await expect(confirmEmailChange('made-up', NOW)).rejects.toMatchObject({ code: ProfileErrorCode.EMAIL_TOKEN_INVALID });
        await expect(confirmEmailChange(registrationToken, NOW)).rejects.toMatchObject({ code: ProfileErrorCode.EMAIL_TOKEN_INVALID });
    });

    it('stops an earlier link from working once a newer one is requested', async () => {
        const user = await createUser();
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'first@example.com', currentPassword: OLD_PASSWORD }, NOW);
        await requestEmailChange(deps, user, { email: 'second@example.com', currentPassword: OLD_PASSWORD }, NOW);

        await expect(confirmEmailChange(tokenOf(mailer.sent), LATER)).rejects.toMatchObject({
            code: ProfileErrorCode.EMAIL_TOKEN_INVALID
        });
        await confirmEmailChange(tokenOf(mailer.sent, 1), LATER);
        expect(await logsInWith('second@example.com')).toBe(true);
    });

    it('refuses the link when another User took the address after it was sent, and keeps it usable', async () => {
        const user = await createUser();
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);
        const token = tokenOf(mailer.sent);
        const peter = await createUser({ username: 'peter', email: 'JANA.NOVA@example.com' });

        await expect(confirmEmailChange(token, LATER)).rejects.toMatchObject({ code: ProfileErrorCode.EMAIL_TAKEN });
        expect(await logsInWith('jana@example.com')).toBe(true);

        await db.user.delete({ where: { id: peter.id } });
        await confirmEmailChange(token, LATER);
        expect(await logsInWith('jana.nova@example.com')).toBe(true);
    });

    it('refuses the link of a User who was disabled after it was sent', async () => {
        const user = await createUser();
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);
        await db.user.update({ where: { id: user.id }, data: { state: UserState.DISABLED } });

        await expect(confirmEmailChange(tokenOf(mailer.sent), LATER)).rejects.toMatchObject({
            code: ProfileErrorCode.EMAIL_TOKEN_INVALID
        });
        expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe('jana@example.com');
    });
});
