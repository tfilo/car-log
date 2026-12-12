// Shared by every way a User is created: Registration and an Admin creating one.
import type { Prisma } from '../generated/prisma/client';

/** Which part of a new User's identity another User already has. */
export type TakenIdentity = 'USERNAME_TAKEN' | 'EMAIL_TAKEN';

/**
 * Serialises User creation until the transaction ends, then reports whether another User already has the username
 * or, failing that, the email; null when both are free. Under the lock two Registrations finishing at once cannot both
 * become the first User, and a Registration and an Admin creating a User cannot both take one username or email.
 * Each caller refuses a taken identity with its own error.
 */
export async function lockAndFindTakenIdentity(
    tx: Prisma.TransactionClient,
    { username, email }: { username: string; email: string }
): Promise<TakenIdentity | null> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('car-log:create-user'))`;
    // username and email are citext, so these matches ignore letter case.
    if (await tx.user.findUnique({ where: { username }, select: { id: true } })) {
        return 'USERNAME_TAKEN';
    }
    if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
        return 'EMAIL_TAKEN';
    }
    return null;
}
