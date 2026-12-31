import { db } from '../db.server';
import { addHours } from '../calendar-date';
import { toDbDateTime } from '../date-time.server';
import { UserState, type Prisma } from '../generated/prisma/client';
import type { Mailer } from '../mail/mailer.types';
import type { PasswordResetInput, PasswordResetRequestInput } from './auth.schema';
import { AuthError, AuthErrorCode } from './auth.errors';
import { assertLinkTokenUsable, createLinkToken, longExpiredLinkWhere, type LinkTokenRefusal } from './link-token.server';
import { clearLoginLimits } from './login-limit.server';
import { setNewPassword } from './new-password.server';
import { hashPassword } from './password.server';
import { assertUserActive } from './session.server';
import { hashToken } from './token.server';
import { lockUserRow } from './user-lock.server';

/**
 * The emails that carry a link to set a password, and how many hours their link works. "Zabudnuté heslo" sends
 * 'password-reset'; an Admin creating a User sends 'user-created', whose link waits longer because nobody expects it.
 * This is the only place the durations are set: each email states its link's duration from here.
 */
const PASSWORD_LINK_HOURS = {
    'password-reset': 1,
    'user-created': 72
} as const;

export type PasswordLinkTemplate = keyof typeof PASSWORD_LINK_HOURS;

const RESET_TOKEN_ERRORS: Record<LinkTokenRefusal, AuthErrorCode> = {
    invalid: AuthErrorCode.RESET_TOKEN_INVALID,
    used: AuthErrorCode.RESET_TOKEN_USED,
    expired: AuthErrorCode.RESET_TOKEN_EXPIRED
};

export type PasswordResetDeps = {
    mailer: Mailer;
    /** Public base URL for links in emails, without a trailing slash. */
    appUrl: string;
};

/**
 * Emails a User a single-use link to set a password with the given template, and waits until it is sent.
 * Both templates link to the same reset page and differ only in their wording and in how long the link works.
 * The link goes to the email the User has when it is stored. Storing it under the lock on their row orders it with an
 * email change made at the same moment: the link is either used up by the change, or sent to the new address.
 */
export async function sendPasswordLink(
    deps: PasswordResetDeps,
    userId: string,
    template: PasswordLinkTemplate,
    now: string
): Promise<void> {
    const validHours = PASSWORD_LINK_HOURS[template];
    const { tokenHash, link } = createLinkToken(deps.appUrl, '/reset-password');
    const user = await db.$transaction(async (tx) => {
        const locked = await lockUserRow(tx, userId);
        if (!locked) {
            throw new Error('The User was deleted before their password link was stored');
        }
        await tx.passwordResetToken.create({
            data: {
                tokenHash,
                userId,
                expiresAt: toDbDateTime(addHours(now, validHours)),
                createdAt: toDbDateTime(now)
            }
        });
        return locked;
    });
    await deps.mailer.send({ to: user.email, template, variables: { username: user.username, link, validHours } });
}

/**
 * "Zabudnuté heslo": emails a reset link to the Active User with this username or email. A Pending or Disabled User
 * gets nothing, as if they did not exist.
 * Answers the same way, in content and in timing, whether or not such a User exists: both cases do only the lookup before
 * answering. The link is created and emailed afterwards, without waiting for it, so neither the database write nor the
 * much slower sending lets the response time reveal who is a User. A failure is logged.
 */
export async function requestPasswordReset(deps: PasswordResetDeps, input: PasswordResetRequestInput, now: string): Promise<void> {
    // username and email are citext, so both matches ignore letter case.
    const user = await db.user.findFirst({
        where: { OR: [{ username: input.identifier }, { email: input.identifier }], state: UserState.ACTIVE },
        select: { id: true }
    });
    if (!user) {
        return;
    }
    sendPasswordLink(deps, user.id, 'password-reset', now).catch((error: unknown) => {
        console.error('Could not send a password reset email', error);
    });
}

/**
 * Throws unless the token is a reset token that is unused and not yet expired, and its User is still Active:
 * a link sent before the User was disabled no longer works.
 */
async function findUsableResetToken(client: Prisma.TransactionClient, token: string, now: string) {
    const stored = await client.passwordResetToken.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { user: { select: { username: true, state: true } } }
    });
    const usable = assertLinkTokenUsable(stored, now, (reason) => new AuthError(RESET_TOKEN_ERRORS[reason]));
    // Whoever holds the link can read the User's email, so telling them the User's state reveals nothing new.
    assertUserActive(usable.user.state);
    return usable;
}

/**
 * Sets a new password from a reset link, with everything that follows from a new password (`setNewPassword`), which also
 * uses up this link. No session is kept. It also ends a wait after failed logins, so the User can log in at once.
 */
export async function resetPassword(input: PasswordResetInput, now: string): Promise<void> {
    // A made-up or used link is refused before the deliberately slow hashing, so it costs the server nothing.
    const { userId } = await findUsableResetToken(db, input.token, now);
    // Hashing runs before the transaction opens, so the transaction stays short; the link is checked again inside it.
    const passwordHash = await hashPassword(input.password);

    await db.$transaction(async (tx) => {
        // Every use of a link locks the User first, so the check under the lock lets only the first of two simultaneous
        // uses through, and sees a User disabled meanwhile.
        const user = await lockUserRow(tx, userId);
        if (!user) {
            throw new AuthError(AuthErrorCode.RESET_TOKEN_INVALID);
        }
        await findUsableResetToken(tx, input.token, now);
        await setNewPassword(tx, { userId, passwordHash, now });
        await clearLoginLimits(tx, { ...user, id: userId }, now);
    });
}

/** Checks a reset link before the User fills in the form, without using it up. Returns whose password it sets. */
export async function checkPasswordResetToken(token: string, now: string): Promise<{ username: string }> {
    const stored = await findUsableResetToken(db, token, now);
    return { username: stored.user.username };
}

/**
 * Deletes the password links of "Zabudnuté heslo" and of created Users that expired at least EXPIRED_LINK_KEPT_DAYS
 * ago, so they do not pile up. Returns how many were deleted.
 */
export async function deleteLongExpiredPasswordLinks(now: string): Promise<number> {
    const { count } = await db.passwordResetToken.deleteMany({ where: longExpiredLinkWhere(now) });
    return count;
}
