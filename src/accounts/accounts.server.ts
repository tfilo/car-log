import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { fromDbDateTime, toDbDateTime } from '../date-time.server';
import { Role, UserState, type Prisma } from '../generated/prisma/client';
import type { Mailer } from '../mail/mailer.types';
import { AccountError, AccountErrorCode } from './accounts.errors';

export type AccountsDeps = {
    mailer: Mailer;
    /** Public base URL for links in emails, without a trailing slash. */
    appUrl: string;
};

/** One row of the Admin's users list. */
export type UserListItem = {
    id: string;
    username: string;
    email: string;
    role: Role;
    state: UserState;
};

/** Refuses the operation unless the acting User is an Admin. The caller resolved them from an Active session. */
function assertAdmin(actor: SessionUser) {
    if (actor.role !== Role.ADMIN) {
        throw new AccountError(AccountErrorCode.FORBIDDEN);
    }
}

const userListSelect = { id: true, username: true, email: true, role: true, state: true, createdAt: true } as const;

/** Every User, for an Admin: Pending accounts first, longest waiting first, then everyone else by username. */
export async function listUsers(actor: SessionUser): Promise<UserListItem[]> {
    assertAdmin(actor);
    // One query, so a User approved meanwhile is listed exactly once.
    const users = (await db.user.findMany({ select: userListSelect, orderBy: { username: 'asc' } })).map(({ createdAt, ...user }) => ({
        ...user,
        createdAt: fromDbDateTime(createdAt)
    }));
    // Wall-clock strings sort in time order. Array.prototype.sort is stable, so Pending accounts created at the same
    // time stay in username order.
    const pending = users.filter((user) => user.state === UserState.PENDING).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const others = users.filter((user) => user.state !== UserState.PENDING);
    return [...pending, ...others].map(({ id, username, email, role, state }) => ({ id, username, email, role, state }));
}

/** Sending an email inside a transaction can take longer than Prisma's default 5 seconds. */
const EMAILING_TRANSACTION = { timeout: 30_000 } as const;

/**
 * Locks a Pending account's row for the rest of the transaction, so a simultaneous approve and reject cannot both act on it.
 * Throws when the account does not exist or is no longer Pending.
 */
async function lockPendingUser(tx: Prisma.TransactionClient, userId: string) {
    const [user] = await tx.$queryRaw<{ id: string; username: string; email: string; state: UserState }[]>`
        SELECT id, username::text AS username, email::text AS email, state::text AS state
        FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    if (!user) {
        throw new AccountError(AccountErrorCode.USER_NOT_FOUND);
    }
    if (user.state !== UserState.PENDING) {
        throw new AccountError(AccountErrorCode.INVALID_ACCOUNT_STATE);
    }
    return user;
}

/**
 * Approval: makes a Pending account Active and emails the person that they can log in.
 * The email is sent before the change is committed: if it cannot be sent, the account stays Pending and the Admin can try again.
 */
export async function approveUser(deps: AccountsDeps, actor: SessionUser, userId: string, now: string): Promise<void> {
    assertAdmin(actor);
    await db.$transaction(async (tx) => {
        const user = await lockPendingUser(tx, userId);
        await tx.user.update({ where: { id: user.id }, data: { state: UserState.ACTIVE, updatedAt: toDbDateTime(now) } });
        await deps.mailer.send({
            to: user.email,
            template: 'account-approved',
            variables: { username: user.username, loginLink: `${deps.appUrl}/login` }
        });
    }, EMAILING_TRANSACTION);
}

/**
 * Rejection: deletes a Pending account and emails the person that it was not approved.
 * The email is sent before the delete is committed: if it cannot be sent, the account stays Pending and the Admin can try again.
 */
export async function rejectUser(deps: AccountsDeps, actor: SessionUser, userId: string): Promise<void> {
    assertAdmin(actor);
    await db.$transaction(async (tx) => {
        const user = await lockPendingUser(tx, userId);
        await tx.user.delete({ where: { id: user.id } });
        await deps.mailer.send({ to: user.email, template: 'account-rejected', variables: { username: user.username } });
    }, EMAILING_TRANSACTION);
}
