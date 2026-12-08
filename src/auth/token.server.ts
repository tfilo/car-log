import { createHash, randomBytes } from 'node:crypto';

/** A new random token (256 bits, base64url) for a link or a session cookie. */
export function generateToken(): string {
    return randomBytes(32).toString('base64url');
}

/** The SHA-256 hash stored in place of a token, so a database leak does not reveal usable tokens. */
export function hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}
