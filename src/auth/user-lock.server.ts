import type { Prisma, UserState } from '../generated/prisma/client';

/** What a caller checks about a User once their row is locked. */
export type LockedUserRow = { username: string; email: string; passwordHash: string; state: UserState };

/**
 * Locks a User's row for the rest of the transaction and returns the User as they are now, or null when they are gone.
 * Refuses nothing itself: each caller makes its own checks under the lock and throws its own errors.
 *
 * Everything that changes a User's password or email takes its locks in this one order, so calls that overlap wait for
 * each other instead of deadlocking:
 *  1. the identity lock (`lockAndFindTakenIdentity`), only when a username or email is being changed;
 *  2. the User's row (this function);
 *  3. their emailed links;
 *  4. their sessions;
 *  5. their counts of failed logins (`clearLoginLimits`).
 * What was read before this lock, such as a link or a password hash, may be out of date: check it again under the lock.
 */
export async function lockUserRow(tx: Prisma.TransactionClient, userId: string): Promise<LockedUserRow | null> {
    const [user] = await tx.$queryRaw<LockedUserRow[]>`
        SELECT username::text AS username, email::text AS email, "passwordHash", state::text AS state
        FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    return user ?? null;
}
