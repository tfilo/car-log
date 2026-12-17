import { toDbDateTime } from '../date-time.server';
import type { Prisma } from '../generated/prisma/client';
import { cancelPendingEmailChange } from './link-token.server';
import { hashToken } from './token.server';

export type NewPassword = {
    userId: string;
    passwordHash: string;
    now: string;
    /** The token of the one session that stays logged in: the one changing the password. Without it, every session ends. */
    keepSessionToken?: string;
};

/**
 * Sets a User's new password with everything that follows from it, so whoever stole the old one is stopped: every
 * password link the User was sent is used up, a pending email change is cancelled, and the User is logged out
 * everywhere else. A new consequence of setting a password belongs here, so that it applies to every way of setting one.
 * Refuses nothing: the caller first locks the User with `lockUserRow`, whose lock order this follows, and makes its own
 * checks under that lock.
 */
export async function setNewPassword(
    tx: Prisma.TransactionClient,
    { userId, passwordHash, now, keepSessionToken }: NewPassword
): Promise<void> {
    const at = toDbDateTime(now);
    await tx.user.update({ where: { id: userId }, data: { passwordHash, passwordSetAt: at, updatedAt: at } });
    await tx.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: at } });
    await cancelPendingEmailChange(tx, userId);
    await tx.session.deleteMany({
        where: { userId, ...(keepSessionToken !== undefined && { tokenHash: { not: hashToken(keepSessionToken) } }) }
    });
}
