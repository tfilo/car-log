import { db } from '../db.server';
import { addHours, isReached, toDbDateTime } from '../date-time.server';
import type { Prisma } from '../generated/prisma/client';
import type { Email, Mailer } from '../mail/mailer.types';
import type { PasswordResetInput, PasswordResetRequestInput } from './auth.schema';
import { AuthError, AuthErrorCode } from './auth.errors';
import { hashPassword } from './password.server';
import { generateToken, hashToken } from './token.server';

/** How long a password reset link works. */
const RESET_TOKEN_HOURS = 1;

export type PasswordResetDeps = {
    mailer: Mailer;
    /** Public base URL for links in emails, without a trailing slash. */
    appUrl: string;
};

type ResetLinkUser = { id: string; username: string; email: string };

/** Stores a new single-use reset token for the User, valid for 1 hour, and returns the email that carries its link. */
async function createResetEmail(deps: PasswordResetDeps, user: ResetLinkUser, now: string): Promise<Email> {
    const token = generateToken();
    await db.passwordResetToken.create({
        data: {
            tokenHash: hashToken(token),
            userId: user.id,
            expiresAt: toDbDateTime(addHours(now, RESET_TOKEN_HOURS)),
            createdAt: toDbDateTime(now)
        }
    });
    const link = `${deps.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
    return { to: user.email, template: 'password-reset', variables: { username: user.username, link } };
}

/**
 * Emails a User a single-use link to set a new password, valid for 1 hour, and waits until it is sent.
 * For callers that know the User, such as an Admin creating one, who then sets their first password the same way.
 */
export async function sendPasswordResetLink(deps: PasswordResetDeps, user: ResetLinkUser, now: string): Promise<void> {
    await deps.mailer.send(await createResetEmail(deps, user, now));
}

/**
 * "Zabudnuté heslo": emails a reset link to the User with this username or email.
 * Answers the same way whether or not such a User exists: the email is sent without waiting for it, because sending takes
 * far longer than anything else here and would let the response time reveal who is a User. A failure to send is logged.
 */
export async function requestPasswordReset(deps: PasswordResetDeps, input: PasswordResetRequestInput, now: string): Promise<void> {
    // username and email are citext, so both matches ignore letter case.
    const user = await db.user.findFirst({
        where: { OR: [{ username: input.identifier }, { email: input.identifier }] },
        select: { id: true, username: true, email: true }
    });
    if (!user) {
        return;
    }
    const email = await createResetEmail(deps, user, now);
    deps.mailer.send(email).catch((error: unknown) => {
        console.error('Could not send a password reset email', error);
    });
}

/** Throws unless the token is a reset token that is unused and not yet expired. */
async function findUsableResetToken(client: Prisma.TransactionClient, token: string, now: string) {
    const stored = await client.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!stored) {
        throw new AuthError(AuthErrorCode.RESET_TOKEN_INVALID);
    }
    if (stored.usedAt) {
        throw new AuthError(AuthErrorCode.RESET_TOKEN_USED);
    }
    if (isReached(stored.expiresAt, now)) {
        throw new AuthError(AuthErrorCode.RESET_TOKEN_EXPIRED);
    }
    return stored;
}

/**
 * Sets a new password from a reset link and ends every session of the User.
 * The link works once, and every other link the User was sent is used up with it.
 */
export async function resetPassword(input: PasswordResetInput, now: string): Promise<void> {
    // A made-up or used link is refused before the deliberately slow hashing, so it costs the server nothing.
    await findUsableResetToken(db, input.token, now);
    // Hashing runs before the transaction opens, so the transaction stays short; the link is checked again inside it.
    const passwordHash = await hashPassword(input.password);

    await db.$transaction(async (tx) => {
        const token = await findUsableResetToken(tx, input.token, now);
        // The condition on usedAt lets only the first of two simultaneous uses of one link through.
        const claimed = await tx.passwordResetToken.updateMany({
            where: { id: token.id, usedAt: null },
            data: { usedAt: toDbDateTime(now) }
        });
        if (claimed.count === 0) {
            throw new AuthError(AuthErrorCode.RESET_TOKEN_USED);
        }
        await tx.passwordResetToken.updateMany({ where: { userId: token.userId, usedAt: null }, data: { usedAt: toDbDateTime(now) } });
        // updateMany, not update: the User may have been deleted since the link was read.
        const updated = await tx.user.updateMany({ where: { id: token.userId }, data: { passwordHash, updatedAt: toDbDateTime(now) } });
        if (updated.count === 0) {
            throw new AuthError(AuthErrorCode.RESET_TOKEN_INVALID);
        }
        // Whoever was logged in with the old password, including whoever may have stolen it, is logged out.
        await tx.session.deleteMany({ where: { userId: token.userId } });
    });
}

/** Checks a reset link before the User fills in the form, without using it up. Returns whose password it sets. */
export async function checkPasswordResetToken(token: string, now: string): Promise<{ username: string }> {
    const stored = await findUsableResetToken(db, token, now);
    const user = await db.user.findUnique({ where: { id: stored.userId }, select: { username: true } });
    if (!user) {
        throw new AuthError(AuthErrorCode.RESET_TOKEN_INVALID);
    }
    return user;
}
