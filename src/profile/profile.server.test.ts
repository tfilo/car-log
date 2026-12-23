import { describe, expect, it, vi } from 'vitest';
import { createInMemoryMailer } from '../../test/in-memory-mailer';
import { expectOneSucceeded, expectSucceededOrRefused, raceForUser } from '../../test/race';
import { createTestUser } from '../../test/test-user';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { EmailVerificationPurpose, Role, UserState } from '../generated/prisma/client';
import type { Email } from '../mail/mailer.types';
import { createLinkToken } from '../auth/link-token.server';
import { AuthErrorCode } from '../auth/auth.errors';
import type { SessionUser } from '../auth/auth.types';
import { checkPasswordResetToken, requestPasswordReset, resetPassword, sendPasswordLink } from '../auth/password-reset.server';
import { login, resolveSession } from '../auth/session.server';
import { disableUser } from '../users/users.server';
import { ProfileErrorCode } from './profile.errors';
import { changePassword, changeUsername, checkEmailChangeToken, confirmEmailChange, requestEmailChange } from './profile.server';

const NOW = '2026-12-08T10:00:00';
const LATER = '2026-12-08T11:00:00';
const APP_URL = 'https://car-log.example.com';
const OLD_PASSWORD = 'Abcdefghij12';
const NEW_PASSWORD = 'Zyxwvutsrq98';
const OTHER_PASSWORD = 'Another12345';

/** Logs the User in and returns the session cookie's token. */
async function logIn(identifier: string, password = OLD_PASSWORD): Promise<string> {
    return (await login({ identifier, password }, NOW)).token;
}

/** Changes the User's password from OLD_PASSWORD in their Profile. */
function change(user: SessionUser, session: string, password = NEW_PASSWORD) {
    return changePassword(user, session, { currentPassword: OLD_PASSWORD, password, passwordConfirmation: password }, LATER);
}

/** Emails the User a "Zabudnuté heslo" link. Returns the address it went to and its token. */
async function passwordLink(user: SessionUser): Promise<{ to: string; token: string }> {
    const { mailer, deps } = setup();
    await sendPasswordLink(deps, user.id, 'password-reset', LATER);
    const [email] = mailer.sent;
    if (email.template !== 'password-reset') {
        throw new Error(`Expected a password reset email, got ${JSON.stringify(email)}`);
    }
    return { to: email.to, token: new URL(email.variables.link).searchParams.get('token')! };
}

/** Emails the User a "Zabudnuté heslo" link and returns its token. */
async function passwordLinkToken(user: SessionUser): Promise<string> {
    return (await passwordLink(user)).token;
}

/** Sets OTHER_PASSWORD from a password link. */
function reset(token: string) {
    return resetPassword({ token, password: OTHER_PASSWORD, passwordConfirmation: OTHER_PASSWORD }, LATER);
}

/** An Admin disables the User. */
function disable(user: SessionUser) {
    return disableUser({ ...user, role: Role.ADMIN }, user.id, LATER);
}

/** Which of the passwords used in these tests log jana in. */
async function workingPasswords(): Promise<string[]> {
    const passwords = [OLD_PASSWORD, NEW_PASSWORD, OTHER_PASSWORD];
    const logins = await Promise.allSettled(passwords.map((password) => login({ identifier: 'jana', password }, LATER)));
    return passwords.filter((_, index) => logins[index].status === 'fulfilled');
}

describe('changePassword', () => {
    it('sets the new password, so only it logs in afterwards', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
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
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const current = await logIn('jana');
        const other = await logIn('jana@example.com');
        const someoneElse = await logIn((await createTestUser('peter', NOW, { password: OLD_PASSWORD })).username);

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
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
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
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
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

    it('uses up every password link the User was sent, so an older email cannot change the password again', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const session = await logIn('jana');
        const first = await passwordLinkToken(user);
        const second = await passwordLinkToken(user);

        await change(user, session);

        for (const token of [first, second]) {
            await expect(reset(token)).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_USED });
        }
        expect(await workingPasswords()).toEqual([NEW_PASSWORD]);
    });

    it('lets only one of two simultaneous changes through', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const session = await logIn('jana');

        const outcomes = await raceForUser(user.id, [() => change(user, session), () => change(user, session, OTHER_PASSWORD)]);

        expectOneSucceeded(outcomes, ProfileErrorCode.WRONG_PASSWORD);
        expect(await workingPasswords()).toHaveLength(1);
    });

    it('is refused when an Admin disables the User at the same moment, and keeps the password', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const session = await logIn('jana');

        const [disabled, changed] = await raceForUser(user.id, [() => disable(user), () => change(user, session)]);

        expect(disabled.status).toBe('fulfilled');
        expect(changed).toMatchObject({ reason: { code: ProfileErrorCode.WRONG_PASSWORD } });
        await db.user.update({ where: { id: user.id }, data: { state: UserState.ACTIVE } });
        expect(await workingPasswords()).toEqual([OLD_PASSWORD]);
    });

    describe.each([
        ['the password change starts first', false],
        ['the other one starts first', true]
    ])('at the same moment as another change, when %s', (_, lastFirst) => {
        it('leaves one working password when a password link is used', async () => {
            const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
            const session = await logIn('jana');
            const token = await passwordLinkToken(user);

            const outcomes = await raceForUser(user.id, [() => change(user, session), () => reset(token)], { lastFirst });

            const [changed, resetOutcome] = outcomes;
            expectSucceededOrRefused(changed, ProfileErrorCode.WRONG_PASSWORD);
            expectSucceededOrRefused(resetOutcome, AuthErrorCode.RESET_TOKEN_USED);
            expect(outcomes.some((outcome) => outcome.status === 'fulfilled')).toBe(true);
            const working = await workingPasswords();
            expect(working).toHaveLength(1);
            expect(working).not.toContain(OLD_PASSWORD);
        });

        it('succeeds when a new email is confirmed, which is either changed or refused', async () => {
            const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
            const session = await logIn('jana');
            const { mailer, deps } = setup();
            await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);

            const [changed, confirmed] = await raceForUser(
                user.id,
                [() => change(user, session), () => confirmEmailChange(tokenOf(mailer.sent), LATER)],
                { lastFirst }
            );

            expect(changed).toMatchObject({ status: 'fulfilled' });
            expectSucceededOrRefused(confirmed, ProfileErrorCode.EMAIL_TOKEN_INVALID);
            const email = confirmed.status === 'fulfilled' ? 'jana.nova@example.com' : 'jana@example.com';
            await expect(login({ identifier: email, password: NEW_PASSWORD }, LATER)).resolves.toBeDefined();
        });

        it('succeeds when an email change is asked for with the old password, and leaves no usable link', async () => {
            const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
            const session = await logIn('jana');
            const { mailer, deps } = setup();

            const [changed, requested] = await raceForUser(
                user.id,
                [
                    () => change(user, session),
                    () => requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, LATER)
                ],
                { lastFirst }
            );

            expect(changed).toMatchObject({ status: 'fulfilled' });
            expectSucceededOrRefused(requested, ProfileErrorCode.WRONG_PASSWORD);
            if (requested.status === 'fulfilled') {
                await expect(confirmEmailChange(tokenOf(mailer.sent), LATER)).rejects.toMatchObject({
                    code: ProfileErrorCode.EMAIL_TOKEN_INVALID
                });
            } else {
                expect(mailer.sent).toEqual([]);
            }
        });
    });
});

describe('changeUsername', () => {
    it('renames the User, so they log in with the new username', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });

        await changeUsername(user, { username: 'jana.novakova' }, LATER);

        await expect(login({ identifier: 'jana.novakova', password: OLD_PASSWORD }, LATER)).resolves.toBeDefined();
        await expect(login({ identifier: 'jana', password: OLD_PASSWORD }, LATER)).rejects.toMatchObject({
            code: AuthErrorCode.INVALID_CREDENTIALS
        });
    });

    it('refuses a username another User has, even in a different letter case', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        await createTestUser('peter', NOW);

        await expect(changeUsername(user, { username: 'PETER' }, LATER)).rejects.toMatchObject({ code: ProfileErrorCode.USERNAME_TAKEN });
        await expect(login({ identifier: 'jana', password: OLD_PASSWORD }, LATER)).resolves.toBeDefined();
    });

    it('accepts the username the User already has', async () => {
        const user = await createTestUser('jana', NOW);

        await expect(changeUsername(user, { username: 'jana' }, LATER)).resolves.toBeUndefined();
    });

    it('refuses a User who no longer exists', async () => {
        const user = await createTestUser('jana', NOW);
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
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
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
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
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
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const { mailer, deps } = setup();

        await expect(
            requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: 'Wrongpassword1' }, NOW)
        ).rejects.toMatchObject({ code: ProfileErrorCode.WRONG_PASSWORD });
        expect(mailer.sent).toHaveLength(0);
    });

    it('refuses an email another User has, even in a different letter case, and sends nothing', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        await createTestUser('peter', NOW);
        const { mailer, deps } = setup();

        await expect(
            requestEmailChange(deps, user, { email: 'Peter@Example.com', currentPassword: OLD_PASSWORD }, NOW)
        ).rejects.toMatchObject({
            code: ProfileErrorCode.EMAIL_TAKEN
        });
        expect(mailer.sent).toHaveLength(0);
    });

    it('refuses the email the User already has', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const { mailer, deps } = setup();

        await expect(
            requestEmailChange(deps, user, { email: 'jana@example.com', currentPassword: OLD_PASSWORD }, NOW)
        ).rejects.toMatchObject({
            code: ProfileErrorCode.EMAIL_UNCHANGED
        });
        expect(mailer.sent).toHaveLength(0);
    });

    it("accepts the User's own email in a different letter case", async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const { mailer, deps } = setup();

        await requestEmailChange(deps, user, { email: 'Jana@Example.com', currentPassword: OLD_PASSWORD }, NOW);
        await confirmEmailChange(tokenOf(mailer.sent), LATER);

        expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe('Jana@Example.com');
    });

    it('refuses a User who no longer exists', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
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
    /** Asks for jana's email to change to jana.nova@example.com and returns the token that confirms it. */
    async function requestedChange(user: SessionUser): Promise<string> {
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);
        return tokenOf(mailer.sent);
    }

    it('uses up every password link the User was sent before, so the old address cannot set a password', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const first = await passwordLinkToken(user);
        const emailToken = await requestedChange(user);
        const second = await passwordLinkToken(user);

        await confirmEmailChange(emailToken, LATER);

        for (const token of [first, second]) {
            await expect(checkPasswordResetToken(token, LATER)).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_USED });
            await expect(reset(token)).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_USED });
        }
        expect(await workingPasswords()).toEqual([OLD_PASSWORD]);
    });

    it('lets a password link requested afterwards go to the new address and work', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        await confirmEmailChange(await requestedChange(user), LATER);
        const { mailer, deps } = setup();

        await requestPasswordReset(deps, { identifier: 'jana' }, LATER);
        await vi.waitFor(() => expect(mailer.sent).toMatchObject([{ to: 'jana.nova@example.com', template: 'password-reset' }]));
        const [email] = mailer.sent;
        if (email.template !== 'password-reset') {
            throw new Error(`Expected a password reset email, got ${JSON.stringify(email)}`);
        }
        await reset(new URL(email.variables.link).searchParams.get('token')!);

        expect(await workingPasswords()).toEqual([OTHER_PASSWORD]);
    });

    it('leaves password links working while the change is only asked for', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const token = await passwordLinkToken(user);

        await requestedChange(user);

        await expect(reset(token)).resolves.toBeUndefined();
    });

    it('leaves password links working when the change is refused', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const token = await passwordLinkToken(user);
        const emailToken = await requestedChange(user);
        await createTestUser('peter', NOW, { email: 'jana.nova@example.com' });

        await expect(confirmEmailChange(emailToken, LATER)).rejects.toMatchObject({ code: ProfileErrorCode.EMAIL_TAKEN });

        await expect(reset(token)).resolves.toBeUndefined();
    });

    it("leaves other Users' password links working", async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const petersToken = await passwordLinkToken(await createTestUser('peter', NOW));

        await confirmEmailChange(await requestedChange(user), LATER);

        await expect(reset(petersToken)).resolves.toBeUndefined();
    });

    describe.each([
        ['the email change starts first', false],
        ['the other one starts first', true]
    ])('at the same moment as another action, when %s', (_, lastFirst) => {
        it('lets only one of it and a password reset through', async () => {
            const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
            const token = await passwordLinkToken(user);
            const emailToken = await requestedChange(user);

            const outcomes = await raceForUser(user.id, [() => confirmEmailChange(emailToken, LATER), () => reset(token)], { lastFirst });

            // A reset that comes first cancels the email change, and an email change that comes first cancels the link.
            expectOneSucceeded(outcomes, [ProfileErrorCode.EMAIL_TOKEN_INVALID, AuthErrorCode.RESET_TOKEN_USED]);
            const emailChanged = outcomes[0].status === 'fulfilled';
            expect(await workingPasswords()).toEqual([emailChanged ? OLD_PASSWORD : OTHER_PASSWORD]);
        });

        it('leaves no working password link that was sent to the old address', async () => {
            const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
            const emailToken = await requestedChange(user);
            let link: Awaited<ReturnType<typeof passwordLink>> | undefined;

            const outcomes = await raceForUser(
                user.id,
                [
                    () => confirmEmailChange(emailToken, LATER),
                    async () => {
                        link = await passwordLink(user);
                    }
                ],
                { lastFirst }
            );

            expect(outcomes).toMatchObject([{ status: 'fulfilled' }, { status: 'fulfilled' }]);
            if (link!.to === 'jana.nova@example.com') {
                await expect(reset(link!.token)).resolves.toBeUndefined();
            } else {
                await expect(reset(link!.token)).rejects.toMatchObject({ code: AuthErrorCode.RESET_TOKEN_USED });
            }
        });
    });

    it('changes the email to the verified address', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);

        await confirmEmailChange(tokenOf(mailer.sent), LATER);

        expect(await logsInWith('jana.nova@example.com')).toBe(true);
        expect(await logsInWith('jana@example.com')).toBe(false);
    });

    it('works only once', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);
        const token = tokenOf(mailer.sent);
        await confirmEmailChange(token, LATER);

        await expect(confirmEmailChange(token, LATER)).rejects.toMatchObject({ code: ProfileErrorCode.EMAIL_TOKEN_USED });
    });

    it('refuses a link 24 hours after it was sent', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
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
        await createTestUser('jana', NOW);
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
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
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
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);
        const token = tokenOf(mailer.sent);
        const peter = await createTestUser('peter', NOW, { email: 'JANA.NOVA@example.com' });

        await expect(confirmEmailChange(token, LATER)).rejects.toMatchObject({ code: ProfileErrorCode.EMAIL_TAKEN });
        expect(await logsInWith('jana@example.com')).toBe(true);

        await db.user.delete({ where: { id: peter.id } });
        await confirmEmailChange(token, LATER);
        expect(await logsInWith('jana.nova@example.com')).toBe(true);
    });

    it('refuses the link of a User who was disabled after it was sent', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);
        await db.user.update({ where: { id: user.id }, data: { state: UserState.DISABLED } });

        await expect(confirmEmailChange(tokenOf(mailer.sent), LATER)).rejects.toMatchObject({
            code: ProfileErrorCode.EMAIL_TOKEN_INVALID
        });
        expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe('jana@example.com');
    });

    it('lets only one of two simultaneous uses of one link through', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);
        const token = tokenOf(mailer.sent);

        const outcomes = await raceForUser(user.id, [() => confirmEmailChange(token, LATER), () => confirmEmailChange(token, LATER)]);

        expectOneSucceeded(outcomes, ProfileErrorCode.EMAIL_TOKEN_USED);
        expect(await logsInWith('jana.nova@example.com')).toBe(true);
    });

    it('is refused when an Admin disables the User at the same moment, and keeps the email', async () => {
        const user = await createTestUser('jana', NOW, { password: OLD_PASSWORD });
        const { mailer, deps } = setup();
        await requestEmailChange(deps, user, { email: 'jana.nova@example.com', currentPassword: OLD_PASSWORD }, NOW);

        const [disabled, confirmed] = await raceForUser(user.id, [
            () => disable(user),
            () => confirmEmailChange(tokenOf(mailer.sent), LATER)
        ]);

        expect(disabled.status).toBe('fulfilled');
        expect(confirmed).toMatchObject({ reason: { code: ProfileErrorCode.EMAIL_TOKEN_INVALID } });
        expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe('jana@example.com');
    });
});
