import { db } from '../db.server';
import type { Prisma } from '../generated/prisma/client';
import { verifyPassword } from './password.server';
import { lockUserRow, type LockedUserRow } from './user-lock.server';

export type VerifiedPassword = {
    userId: string;
    password: string;
    /** The stored hash the password was found to match before the transaction. */
    verifiedHash: string;
    /** The refusal when the User's password is no longer this one. */
    wrongPassword: () => Error;
};

/** Rolls the transaction back when the stored hash is not the verified one. */
class PasswordHashReplaced extends Error {
    readonly currentHash: string;

    constructor(currentHash: string) {
        super('The password hash was replaced after the password was verified');
        this.currentHash = currentHash;
    }
}

/**
 * Runs `work` in a transaction in which the verified password is certainly still the User's. `work` locks the User's row
 * by calling `lockUser`, in its place in the lock order of `lockUserRow`, and gets null when the User is gone.
 *
 * A stored hash that is no longer the verified one does not yet mean another password: a login may have hashed the same
 * password again with new Argon2 parameters. The transaction is then rolled back, the password is verified against the
 * new hash (outside the transaction, so the slow hashing holds no lock), and `work` runs again from the start. So `work`
 * must do nothing that a rollback does not undo.
 */
export async function withVerifiedPassword<T>(
    { userId, password, verifiedHash, wrongPassword }: VerifiedPassword,
    work: (tx: Prisma.TransactionClient, lockUser: () => Promise<LockedUserRow | null>) => Promise<T>
): Promise<T> {
    let expectedHash = verifiedHash;
    for (;;) {
        try {
            return await db.$transaction((tx) =>
                work(tx, async () => {
                    const user = await lockUserRow(tx, userId);
                    if (user && user.passwordHash !== expectedHash) {
                        throw new PasswordHashReplaced(user.passwordHash);
                    }
                    return user;
                })
            );
        } catch (error) {
            if (!(error instanceof PasswordHashReplaced)) {
                throw error;
            }
            if (!(await verifyPassword(password, error.currentHash))) {
                throw wrongPassword();
            }
            expectedHash = error.currentHash;
        }
    }
}
