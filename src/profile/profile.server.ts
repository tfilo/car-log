import type { SessionUser } from '../auth/auth.types';
import { VERIFICATION_LINK_HOURS, assertLinkTokenUsable, createLinkToken, type LinkTokenRefusal } from '../auth/link-token.server';
import { hashPassword, verifyPassword } from '../auth/password.server';
import { hashToken } from '../auth/token.server';
import { db } from '../db.server';
import { addHours } from '../calendar-date';
import { toDbDateTime } from '../date-time.server';
import { EmailVerificationPurpose, UserState, type Prisma } from '../generated/prisma/client';
import type { Mailer } from '../mail/mailer.types';
import { ProfileError, ProfileErrorCode } from './profile.errors';
import { lockAndFindTakenIdentity } from '../users/user-identity.server';
import type { EmailChangeInput, PasswordChangeInput, UsernameChangeInput } from './profile.schema';

export type ProfileDeps = {
    mailer: Mailer;
    /** Public base URL for links in emails, without a trailing slash. */
    appUrl: string;
};

const EMAIL_TOKEN_ERRORS: Record<LinkTokenRefusal, ProfileErrorCode> = {
    invalid: ProfileErrorCode.EMAIL_TOKEN_INVALID,
    used: ProfileErrorCode.EMAIL_TOKEN_USED,
    expired: ProfileErrorCode.EMAIL_TOKEN_EXPIRED
};

/**
 * Cancels the User's pending email change, so its link no longer works. A new password does this: whoever asked for the
 * change with a stolen password cannot finish it.
 */
export async function cancelPendingEmailChange(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await tx.emailVerificationToken.deleteMany({ where: { userId, purpose: EmailVerificationPurpose.EMAIL_CHANGE } });
}

/**
 * Throws unless the password is the Active User's current one. Returns the hash it matched, so a change can make sure
 * the password was not changed meanwhile.
 */
async function assertCurrentPassword(actor: SessionUser, currentPassword: string): Promise<string> {
    const user = await db.user.findUnique({ where: { id: actor.id }, select: { passwordHash: true, state: true } });
    if (user?.state !== UserState.ACTIVE) {
        throw new ProfileError(ProfileErrorCode.UNAUTHENTICATED);
    }
    if (!(await verifyPassword(currentPassword, user.passwordHash))) {
        throw new ProfileError(ProfileErrorCode.WRONG_PASSWORD);
    }
    return user.passwordHash;
}

/**
 * Changes the User's password after checking their current one, and ends every other session of theirs, so whoever
 * is logged in elsewhere, maybe with a stolen password, is logged out. The session that made the change stays.
 * Every password reset link the User was sent is used up too, and a pending email change is cancelled: whoever asked
 * for it with a stolen password cannot finish it.
 */
export async function changePassword(actor: SessionUser, sessionToken: string, input: PasswordChangeInput, now: string): Promise<void> {
    const currentHash = await assertCurrentPassword(actor, input.currentPassword);
    // Hashing runs before the transaction opens, so the transaction stays short.
    const passwordHash = await hashPassword(input.password);

    await db.$transaction(async (tx) => {
        // The condition on the old hash lets only the first of two simultaneous changes through: the second one's
        // current password is no longer the User's. updateMany also copes with a User deleted or disabled meanwhile.
        const updated = await tx.user.updateMany({
            where: { id: actor.id, state: UserState.ACTIVE, passwordHash: currentHash },
            data: { passwordHash, passwordSetAt: toDbDateTime(now), updatedAt: toDbDateTime(now) }
        });
        if (updated.count === 0) {
            throw new ProfileError(ProfileErrorCode.WRONG_PASSWORD);
        }
        await tx.passwordResetToken.updateMany({ where: { userId: actor.id, usedAt: null }, data: { usedAt: toDbDateTime(now) } });
        await cancelPendingEmailChange(tx, actor.id);
        await tx.session.deleteMany({ where: { userId: actor.id, tokenHash: { not: hashToken(sessionToken) } } });
    });
}

/** Changes the User's username. Another User's username, in any letter case, is refused. */
export async function changeUsername(actor: SessionUser, input: UsernameChangeInput, now: string): Promise<void> {
    await db.$transaction(async (tx) => {
        const taken = await lockAndFindTakenIdentity(tx, { username: input.username }, actor.id);
        if (taken) {
            throw new ProfileError(ProfileErrorCode[taken]);
        }
        // updateMany, not update: the User may have been deleted or disabled since the session was read.
        const updated = await tx.user.updateMany({
            where: { id: actor.id, state: UserState.ACTIVE },
            data: { username: input.username, updatedAt: toDbDateTime(now) }
        });
        if (updated.count === 0) {
            throw new ProfileError(ProfileErrorCode.UNAUTHENTICATED);
        }
    });
}

/**
 * Starts changing the User's email after checking their current password, so someone using a session left open cannot
 * move the email elsewhere and then reset the password with it.
 * Emails a single-use verification link, valid for 24 hours, to the new address, and tells the current address which
 * address the change was asked for: if the User did not ask, changing the password cancels it.
 * The email changes only when the link is used, so a typo cannot lock the User out. Only the latest link works.
 * Another User's email, in any letter case, is refused: the User is logged in, so telling them reveals nothing a
 * visitor could not learn.
 */
export async function requestEmailChange(deps: ProfileDeps, actor: SessionUser, input: EmailChangeInput, now: string): Promise<void> {
    // Checked before the transaction opens, so the deliberately slow hashing does not hold the locks.
    await assertCurrentPassword(actor, input.currentPassword);
    const { tokenHash, link } = createLinkToken(deps.appUrl, '/verify-email');
    const currentUser = await db.$transaction(async (tx) => {
        // The identity lock first, as everywhere else, then the User's row: locked, it cannot be deleted before the
        // token that points at it is stored.
        const taken = await lockAndFindTakenIdentity(tx, { email: input.email }, actor.id);
        const [user] = await tx.$queryRaw<{ username: string; email: string; state: UserState }[]>`
            SELECT username::text AS username, email::text AS email, state::text AS state
            FROM "User" WHERE id = ${actor.id}::uuid FOR UPDATE`;
        if (user?.state !== UserState.ACTIVE) {
            throw new ProfileError(ProfileErrorCode.UNAUTHENTICATED);
        }
        // Compared exactly: the User may change only the letter case of their own email.
        if (input.email === user.email) {
            throw new ProfileError(ProfileErrorCode.EMAIL_UNCHANGED);
        }
        if (taken) {
            throw new ProfileError(ProfileErrorCode[taken]);
        }
        await cancelPendingEmailChange(tx, actor.id);
        await tx.emailVerificationToken.create({
            data: {
                tokenHash,
                email: input.email,
                purpose: EmailVerificationPurpose.EMAIL_CHANGE,
                userId: actor.id,
                expiresAt: toDbDateTime(addHours(now, VERIFICATION_LINK_HOURS)),
                createdAt: toDbDateTime(now)
            }
        });
        return user;
    });
    // The current address is told first: if that email cannot be sent, no link goes out either.
    await deps.mailer.send({
        to: currentUser.email,
        template: 'email-change-requested',
        variables: { username: currentUser.username, newEmail: input.email }
    });
    await deps.mailer.send({
        to: input.email,
        template: 'email-change-verification',
        variables: { username: currentUser.username, link, validHours: VERIFICATION_LINK_HOURS }
    });
}

/**
 * Throws unless the token is an email change token that is unused and not yet expired, and its User is still Active:
 * a link sent before the User was disabled no longer works.
 */
async function findUsableEmailToken(client: Prisma.TransactionClient, token: string, now: string) {
    const stored = await client.emailVerificationToken.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { user: { select: { state: true } } }
    });
    const ofActiveUser =
        stored?.purpose === EmailVerificationPurpose.EMAIL_CHANGE && stored.user?.state === UserState.ACTIVE ? stored : null;
    const usable = assertLinkTokenUsable(ofActiveUser, now, (reason) => new ProfileError(EMAIL_TOKEN_ERRORS[reason]));
    return { ...usable, userId: usable.userId! };
}

/** Checks an email change link before the User confirms it, without using it up. Returns the new email. */
export async function checkEmailChangeToken(token: string, now: string): Promise<{ email: string }> {
    const stored = await findUsableEmailToken(db, token, now);
    return { email: stored.email };
}

/**
 * Uses an email change link once and gives its User the verified email. Works without a session, so the link can be
 * opened in any browser. If another User has taken the address since the link was sent, the change is refused and the
 * link stays usable.
 */
export async function confirmEmailChange(token: string, now: string): Promise<void> {
    await db.$transaction(async (tx) => {
        const stored = await findUsableEmailToken(tx, token, now);
        // The lock orders this change after any User created or changed at the same time with the same email.
        const taken = await lockAndFindTakenIdentity(tx, { email: stored.email }, stored.userId);
        if (taken) {
            throw new ProfileError(ProfileErrorCode[taken]);
        }
        // The condition on usedAt lets only the first of two simultaneous uses of one link through.
        const claimed = await tx.emailVerificationToken.updateMany({
            where: { id: stored.id, usedAt: null },
            data: { usedAt: toDbDateTime(now) }
        });
        if (claimed.count === 0) {
            throw new ProfileError(ProfileErrorCode.EMAIL_TOKEN_USED);
        }
        // updateMany, not update: the User may have been deleted or disabled since the link was read.
        const updated = await tx.user.updateMany({
            where: { id: stored.userId, state: UserState.ACTIVE },
            data: { email: stored.email, updatedAt: toDbDateTime(now) }
        });
        if (updated.count === 0) {
            throw new ProfileError(ProfileErrorCode.EMAIL_TOKEN_INVALID);
        }
    });
}
