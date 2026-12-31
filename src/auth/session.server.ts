import { db } from '../db.server';
import { addDays } from '../calendar-date';
import { isReached, toDbDateTime } from '../date-time.server';
import { UserState, type User } from '../generated/prisma/client';
import type { LoginInput } from './auth.schema';
import { AuthError, AuthErrorCode, isAuthError } from './auth.errors';
import type { SessionUser } from './auth.types';
import { clearLoginLimits, countLoginAttempt } from './login-limit.server';
import { hasCurrentParameters, hashPassword, verifyAgainstDummyHash, verifyPassword } from './password.server';
import { generateToken, hashToken } from './token.server';
import { withVerifiedPassword } from './verified-password.server';

/** A session ends this many days after it was last used. */
export const SESSION_DAYS = 30;

/** What a login returns: the token for the session cookie, and when the session ends. */
type StartedSession = { token: string; expiresAt: string };

/** The User columns a SessionUser is read from. */
export const sessionUserSelect = { id: true, username: true, email: true, role: true } as const;

/** Throws unless the User is Active: a Pending or Disabled User can neither log in nor set a new password. */
export function assertUserActive(state: UserState): void {
    if (state === UserState.PENDING) {
        throw new AuthError(AuthErrorCode.USER_PENDING);
    }
    if (state === UserState.DISABLED) {
        throw new AuthError(AuthErrorCode.USER_DISABLED);
    }
}

/**
 * Checks a username or email and a password, and starts a session for an Active User.
 * Returns the token for the session cookie; only its hash is stored.
 * A login is also where a hash made with other Argon2 parameters than the configured ones is replaced. The password stays
 * the same, so nothing that follows from a new one (`setNewPassword`) happens.
 *
 * Repeated failures are slowed down (login-limit.server.ts). Every login that starts no session is a failure, so the
 * right password of a Pending or Disabled User counts as one too. One whose password is right succeeds, and clears the
 * count, when it was within the limit as it started, even if others failing meanwhile have reached it.
 */
export async function login(input: LoginInput, now: string): Promise<StartedSession> {
    // username and email are citext, so both matches ignore letter case.
    const user = await db.user.findFirst({ where: { OR: [{ username: input.identifier }, { email: input.identifier }] } });
    const attempt = await countLoginAttempt(input.identifier, user?.id, now);
    if (attempt.refused) {
        throw new AuthError(AuthErrorCode.TOO_MANY_FAILED_LOGINS);
    }
    try {
        return await startSession(user, input.password, attempt.userWaiting, now);
    } catch (error) {
        if (isAuthError(error) && attempt.startsWaitMinutes !== null) {
            // What was typed is not logged when it names no User: people type their password into the wrong field.
            const whose = user ? `the User ${user.username}` : 'a username or email that no User has';
            console.warn(`Too many failed logins for ${whose}: refusing more for ${attempt.startsWaitMinutes} min`);
        }
        throw error;
    }
}

/**
 * The part of `login` after its attempt was counted: checks the password of the User found, if any, and starts the session.
 * With `userWaiting`, even the right password is refused as a wrong one, after the same work.
 */
async function startSession(user: User | null, password: string, userWaiting: boolean, now: string): Promise<StartedSession> {
    const passwordMatches = user ? await verifyPassword(password, user.passwordHash) : await verifyAgainstDummyHash(password);
    if (!user || !passwordMatches || userWaiting) {
        throw new AuthError(AuthErrorCode.INVALID_CREDENTIALS);
    }

    // Hashing runs before the transaction opens, so the transaction stays short.
    const renewedHash = hasCurrentParameters(user.passwordHash) ? null : await hashPassword(password);
    const token = generateToken();
    const expiresAt = addDays(now, SESSION_DAYS);
    const wrongPassword = () => new AuthError(AuthErrorCode.INVALID_CREDENTIALS);
    const verified = { userId: user.id, password, verifiedHash: user.passwordHash, wrongPassword };
    await withVerifiedPassword(verified, async (tx, lockUser) => {
        // The User may have been disabled or given a new password while theirs was checked. Both end the User's sessions
        // under this lock, so a session started from what was read before it would outlive them.
        const locked = await lockUser();
        if (!locked) {
            throw wrongPassword();
        }
        // The User's state is revealed only to someone who knows the password.
        assertUserActive(locked.state);
        // A login at the same moment may have renewed the hash already.
        if (renewedHash !== null && !hasCurrentParameters(locked.passwordHash)) {
            await tx.user.update({ where: { id: user.id }, data: { passwordHash: renewedHash } });
        }
        await tx.session.create({
            data: {
                tokenHash: hashToken(token),
                userId: user.id,
                expiresAt: toDbDateTime(expiresAt),
                lastUsedAt: toDbDateTime(now),
                createdAt: toDbDateTime(now)
            }
        });
        await clearLoginLimits(tx, { ...locked, id: user.id }, now);
    });
    return { token, expiresAt };
}

/**
 * Finds the User of a session cookie's token and extends the session to 30 days from `now`.
 * Returns null for an unknown or expired session, or one whose User is no longer Active; an expired session is deleted.
 */
export async function resolveSession(token: string, now: string): Promise<{ user: SessionUser; expiresAt: string } | null> {
    const session = await db.session.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { user: { select: { ...sessionUserSelect, state: true } } }
    });
    if (!session) {
        return null;
    }
    if (isReached(session.expiresAt, now)) {
        await db.session.deleteMany({ where: { id: session.id } });
        return null;
    }
    const { state, ...user } = session.user;
    if (state !== UserState.ACTIVE) {
        return null;
    }

    const expiresAt = addDays(now, SESSION_DAYS);
    // updateMany, not update: a logout in another tab may delete the session after it was read,
    // and then this request is simply logged out rather than failing.
    const extended = await db.session.updateMany({
        where: { id: session.id },
        data: { expiresAt: toDbDateTime(expiresAt), lastUsedAt: toDbDateTime(now) }
    });
    if (extended.count === 0) {
        return null;
    }
    return { user, expiresAt };
}

/** Ends the session of a session cookie's token. Unknown tokens are ignored. */
export async function logout(token: string): Promise<void> {
    await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

/**
 * Deletes every session whose expiry has been reached at `now`, so a cookie that never comes back does not leave
 * its session behind. The same rule as `isReached` in `resolveSession`: a session expires at its `expiresAt`.
 * Returns how many were deleted; running it again, or at the same time, only finds fewer.
 */
export async function deleteExpiredSessions(now: string): Promise<number> {
    const { count } = await db.session.deleteMany({ where: { expiresAt: { lte: toDbDateTime(now) } } });
    return count;
}
