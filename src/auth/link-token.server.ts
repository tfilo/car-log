import { isReached } from '../date-time.server';
import { AuthError, type AuthErrorCode } from './auth.errors';
import { generateToken, hashToken } from './token.server';

/** A new single-use token for an emailed link: the hash to store, and the link that carries the token itself. */
export function createLinkToken(appUrl: string, path: string): { tokenHash: string; link: string } {
    const token = generateToken();
    return { tokenHash: hashToken(token), link: `${appUrl}${path}?token=${encodeURIComponent(token)}` };
}

/** The codes a kind of link is refused with, so each kind can tell the User what to do next. */
export type LinkTokenErrors = { invalid: AuthErrorCode; used: AuthErrorCode; expired: AuthErrorCode };

/** Returns the stored link token if there is one, unused and not yet expired; otherwise throws the matching code. */
export function assertLinkTokenUsable<T extends { usedAt: Date | null; expiresAt: Date }>(
    stored: T | null,
    now: string,
    errors: LinkTokenErrors
): T {
    if (!stored) {
        throw new AuthError(errors.invalid);
    }
    if (stored.usedAt) {
        throw new AuthError(errors.used);
    }
    if (isReached(stored.expiresAt, now)) {
        throw new AuthError(errors.expired);
    }
    return stored;
}
