// Shared by every way a User gets a username or an email: Registration, an Admin creating one, and a User changing
// their own on the Profile page.
import type { Prisma } from '../generated/prisma/client';

/** Which part of a User's identity another User already has. */
export type TakenIdentity = 'USERNAME_TAKEN' | 'EMAIL_TAKEN';

/**
 * Serialises every change to who has which username or email until the transaction ends, then reports whether another
 * User already has the given username or, failing that, the given email; null when both are free. `exceptUserId` names
 * the User taking them, who does not count. Under the lock two Registrations finishing at once cannot both become the
 * first User, and no two of Registration, an Admin creating a User and a User changing their own can take one username
 * or email. Each caller refuses a taken identity with its own error.
 */
export async function lockAndFindTakenIdentity(
    tx: Prisma.TransactionClient,
    { username, email }: { username?: string; email?: string },
    exceptUserId?: string
): Promise<TakenIdentity | null> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('car-log:user-identity'))`;
    const other = exceptUserId === undefined ? {} : { id: { not: exceptUserId } };
    // username and email are citext, so these matches ignore letter case.
    if (username !== undefined && (await tx.user.findFirst({ where: { username, ...other }, select: { id: true } }))) {
        return 'USERNAME_TAKEN';
    }
    if (email !== undefined && (await tx.user.findFirst({ where: { email, ...other }, select: { id: true } }))) {
        return 'EMAIL_TAKEN';
    }
    return null;
}
