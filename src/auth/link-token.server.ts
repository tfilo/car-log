import { addDays } from '../calendar-date';
import { db } from '../db.server';
import { isReached, toDbDateTime } from '../date-time.server';
import { EmailVerificationPurpose, type Prisma } from '../generated/prisma/client';
import { generateToken, hashToken } from './token.server';

/** How long a link that verifies an email address works: for Registration, and for a User changing their email. */
export const VERIFICATION_LINK_HOURS = 24;

/** A new single-use token for an emailed link: the hash to store, and the link that carries the token itself. */
export function createLinkToken(appUrl: string, path: string): { tokenHash: string; link: string } {
    const token = generateToken();
    return { tokenHash: hashToken(token), link: `${appUrl}${path}?token=${encodeURIComponent(token)}` };
}

/** Why a link is refused. */
export type LinkTokenRefusal = 'invalid' | 'used' | 'expired';

/**
 * Returns the stored link token if there is one, unused and not yet expired; otherwise throws the error `refuse` makes
 * for the reason, so each kind of link can tell the User what to do next.
 */
export function assertLinkTokenUsable<T extends { usedAt: Date | null; expiresAt: Date }>(
    stored: T | null,
    now: string,
    refuse: (reason: LinkTokenRefusal) => Error
): T {
    if (!stored) {
        throw refuse('invalid');
    }
    if (stored.usedAt) {
        throw refuse('used');
    }
    if (isReached(stored.expiresAt, now)) {
        throw refuse('expired');
    }
    return stored;
}

/**
 * Cancels the User's pending email change, so its link no longer works: a new password does this, and so does asking
 * for another change. The caller holds the lock on the User's row (`lockUserRow`).
 */
export async function cancelPendingEmailChange(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await tx.emailVerificationToken.deleteMany({ where: { userId, purpose: EmailVerificationPurpose.EMAIL_CHANGE } });
}

/**
 * Uses up every unused password link the User was sent, so none of them can set a password any more: a new password does
 * this, and so does a new email. The caller holds the lock on the User's row (`lockUserRow`).
 */
export async function cancelPasswordLinks(tx: Prisma.TransactionClient, userId: string, now: string): Promise<void> {
    await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: toDbDateTime(now) } });
}

/**
 * How many days a link is kept after it expires. Until then, opening it still says it was used or has expired, and
 * what to do next; only after that is it deleted, and the link is refused as invalid.
 */
export const EXPIRED_LINK_KEPT_DAYS = 7;

/**
 * The links that expired at least EXPIRED_LINK_KEPT_DAYS ago, used or not: a link expires at its `expiresAt`, the same
 * cut-off as `isReached`. For a delete of any kind of link, which can then run again, or at the same time, safely.
 */
export function longExpiredLinkWhere(now: string) {
    return { expiresAt: { lte: toDbDateTime(addDays(now, -EXPIRED_LINK_KEPT_DAYS)) } };
}

/**
 * Deletes the email verification links of Registrations and email changes that expired at least
 * EXPIRED_LINK_KEPT_DAYS ago, so they do not pile up. Returns how many were deleted.
 */
export async function deleteLongExpiredVerificationLinks(now: string): Promise<number> {
    const { count } = await db.emailVerificationToken.deleteMany({ where: longExpiredLinkWhere(now) });
    return count;
}
