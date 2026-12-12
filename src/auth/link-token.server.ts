import { isReached } from '../date-time.server';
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
