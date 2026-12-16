import { db } from '../db.server';
import { isReached, toDbDateTime } from '../date-time.server';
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
 * Deletes every email verification link that can no longer be used: used ones, and those whose `expiresAt` has been
 * reached, so the links of Registrations and email changes do not pile up. These are the links `assertLinkTokenUsable`
 * refuses as used or expired, with the same cut-off as `isReached`: a link expires at its `expiresAt`.
 * Returns how many were deleted; running it again, or at the same time, only finds fewer.
 */
export async function deleteUnusableVerificationLinks(now: string): Promise<number> {
    const { count } = await db.emailVerificationToken.deleteMany({
        where: { OR: [{ usedAt: { not: null } }, { expiresAt: { lte: toDbDateTime(now) } }] }
    });
    return count;
}
