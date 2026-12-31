// Slows down guessing one User's password, beside the reverse proxy's limit per address. MAX_FAILURES failed logins within
// WINDOW_MINUTES start a wait, in which every login is refused, even with the right password. The first failure after a wait
// starts one twice as long, up to LONGEST_WAIT_MINUTES. A successful login or a new password clears the count. It also
// ends on its own, WINDOW_MINUTES after the last wait or, before there is one, after the last failure.
//
// Every attempt is counted twice:
//  - for the typed identifier, whether or not such a User exists. Only this count decides whether the visitor is told to
//    wait, so what they see depends only on what they typed.
//  - for the User it names, whether by username or by email. This count decides whether a right password is accepted.
// While only the User's count is in its wait, a login is refused as if the password were wrong. Saying "try again later"
// there would tell whoever used up the attempts of a username which email belongs to it.
import { createHmac } from 'node:crypto';
import { addMinutes } from '../calendar-date';
import { getEnv } from '../config/env.server';
import { isReached, toDbDateTime } from '../date-time.server';
import { db } from '../db.server';
import { Prisma, type LoginLimit } from '../generated/prisma/client';

const MAX_FAILURES = 10;
const WINDOW_MINUTES = 15;
const FIRST_WAIT_MINUTES = 1;
const LONGEST_WAIT_MINUTES = 15;

/** Attempts read the clock before they wait for each other's locks, so one may come this much before a wait it finds. */
const CLOCK_TOLERANCE_MINUTES = 1;

/**
 * Typed identifiers are counted in this many groups, chosen by their hash, so made-up ones can never fill more than two
 * rows per group. That is about 130 MB in all, and a few times that during a flood, until vacuum removes the dead rows.
 * Nothing is evicted to make room, which would let a flood of made-up identifiers erase a count. Two identifiers in one
 * group share a count: for 20 of them (10 Users), the chance that any two do is under 0.1 %. Existing identifiers are
 * grouped like all others, or a shared count would tell them apart.
 */
const IDENTIFIER_GROUPS = 2 ** 18;

/**
 * The group of a username or email, in lower case because both are matched regardless of it. The hash is keyed with the
 * password pepper, so nobody without it can work out which identifiers share a group, or test guesses of what was typed
 * against the stored groups. With another pepper, only the running counts of typed identifiers start from zero.
 */
function identifierGroup(identifier: string): number {
    const { pepper } = getEnv().passwordHashing;
    const digest = createHmac('sha256', pepper).update(`login-limit:${identifier.toLowerCase()}`).digest();
    return digest.readUInt32BE(0) % IDENTIFIER_GROUPS;
}

const identifierKey = (identifier: string) => `identifier:${identifierGroup(identifier)}`;
const userKey = (userId: string) => `user:${userId}`;

/**
 * Locks the counts with these keys for the rest of the transaction, creating the missing ones, and returns them by key.
 * They are always locked in the order of their keys, so calls that overlap wait for each other instead of deadlocking.
 */
async function lockLimits(tx: Prisma.TransactionClient, keys: string[], now: string): Promise<Map<string, LoginLimit>> {
    const sortedKeys = [...new Set(keys)].sort();
    // DO UPDATE, although it changes nothing, because DO NOTHING would not lock a row that exists.
    await tx.$executeRaw`
        INSERT INTO "LoginLimit" (key, "failedAt", "expiresAt")
        VALUES ${Prisma.join(sortedKeys.map((key) => Prisma.sql`(${key}, '{}', ${now}::timestamp)`))}
        ON CONFLICT (key) DO UPDATE SET key = EXCLUDED.key`;
    const limits = await tx.loginLimit.findMany({ where: { key: { in: sortedKeys } } });
    return new Map(limits.map((limit) => [limit.key, limit]));
}

/**
 * Whether the wait of this count is running at `now`. Its end alone does not tell: wall-clock time goes back an hour when
 * daylight saving ends, and a wait from before that would last the extra hour. So one that starts only after `now` does
 * not count. In the repeated hour a wait may then hold once more, when the clock reaches its time again.
 */
function isWaiting({ refusedUntil, waitMinutes }: LoginLimit, now: string): boolean {
    if (refusedUntil === null || waitMinutes === null || isReached(refusedUntil, now)) {
        return false;
    }
    return isReached(refusedUntil, addMinutes(now, waitMinutes + CLOCK_TOLERANCE_MINUTES));
}

/** The count after one more failure at `now`, which is not during a wait. */
function withFailure(limit: LoginLimit, now: string) {
    const previousWait = isReached(limit.expiresAt, now) ? null : limit.waitMinutes;
    const windowStart = addMinutes(now, -WINDOW_MINUTES);
    const failedAt = [...limit.failedAt.filter((moment) => !isReached(moment, windowStart)), toDbDateTime(now)];
    if (previousWait === null && failedAt.length < MAX_FAILURES) {
        return { failedAt, waitMinutes: null, refusedUntil: null, expiresAt: toDbDateTime(addMinutes(now, WINDOW_MINUTES)) };
    }
    const waitMinutes = previousWait === null ? FIRST_WAIT_MINUTES : Math.min(previousWait * 2, LONGEST_WAIT_MINUTES);
    return {
        failedAt: [],
        waitMinutes,
        refusedUntil: toDbDateTime(addMinutes(now, waitMinutes)),
        // Kept past the wait, so waiting it out does not give MAX_FAILURES new attempts at once.
        expiresAt: toDbDateTime(addMinutes(now, waitMinutes + WINDOW_MINUTES))
    };
}

export type LoginAttempt =
    /** The typed identifier is in its wait: refuse without checking the password, and say so. */
    | { refused: true }
    | {
          refused: false;
          /** The User is in their own wait: check the password all the same, then refuse as if it were wrong. */
          userWaiting: boolean;
          /**
           * The wait in minutes that starts if this attempt fails, of either count (the longer one), or null for none.
           * Meant for the log, with nothing about whose wait it is: what was typed may be a password in the wrong field.
           */
          startsWaitMinutes: number | null;
      };

/**
 * Counts a login as failed before its password is checked, which takes long: attempts made at the same moment then cannot
 * all pass before the first of them is counted. A login that succeeds clears the count again (`clearLoginLimits`).
 * Does the same work whether or not the identifier names a User: one that names none has a second count of its own.
 */
export async function countLoginAttempt(identifier: string, userId: string | undefined, now: string): Promise<LoginAttempt> {
    const typedKey = identifierKey(identifier);
    const ownKey = userId === undefined ? `no-user:${identifierGroup(identifier)}` : userKey(userId);
    return db.$transaction(async (tx) => {
        const limits = await lockLimits(tx, [typedKey, ownKey], now);
        const typed = limits.get(typedKey)!;
        const own = limits.get(ownKey)!;
        if (isWaiting(typed, now)) {
            return { refused: true };
        }
        const typedAfter = withFailure(typed, now);
        await tx.loginLimit.update({ where: { key: typedKey }, data: typedAfter });
        const userWaiting = isWaiting(own, now);
        // An attempt during the User's wait is refused whatever the password, so it guesses nothing and does not make the
        // wait longer. The row is written all the same, so that the answer takes as long.
        const { failedAt, waitMinutes, refusedUntil, expiresAt } = userWaiting ? own : withFailure(own, now);
        await tx.loginLimit.update({ where: { key: ownKey }, data: { failedAt, waitMinutes, refusedUntil, expiresAt } });
        const startedWaits = [typedAfter.waitMinutes, userWaiting ? null : waitMinutes].filter((minutes) => minutes !== null);
        return { refused: false, userWaiting, startsWaitMinutes: startedWaits.length > 0 ? Math.max(...startedWaits) : null };
    });
}

/**
 * Clears the counts of a User and of the identifiers they can log in with, attempts still being checked included.
 * The caller holds the lock on the User's row (`lockUserRow`).
 */
export async function clearLoginLimits(
    tx: Prisma.TransactionClient,
    user: { id: string; username: string; email: string },
    now: string
): Promise<void> {
    const keys = [userKey(user.id), identifierKey(user.username), identifierKey(user.email)];
    await lockLimits(tx, keys, now);
    await tx.loginLimit.deleteMany({ where: { key: { in: keys } } });
}

/**
 * Deletes the counts that no longer have any effect at `now`. Returns how many were deleted; running it again, or at the
 * same time, only finds fewer. A count that a login is using at that moment is skipped, so the two cannot deadlock.
 */
export async function deleteExpiredLoginLimits(now: string): Promise<number> {
    return db.$executeRaw`
        DELETE FROM "LoginLimit" WHERE id IN (
            SELECT id FROM "LoginLimit" WHERE "expiresAt" <= ${now}::timestamp FOR UPDATE SKIP LOCKED
        )`;
}
