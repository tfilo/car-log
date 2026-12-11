import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { fromDbDateTime, toDbDateTime } from '../date-time.server';
import { Role, UserState, type Prisma } from '../generated/prisma/client';
import type { Email, Mailer } from '../mail/mailer.types';
import { UsersError, UsersErrorCode } from './users.errors';

export type UsersDeps = {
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
        throw new UsersError(UsersErrorCode.FORBIDDEN);
    }
}

const userListSelect = { id: true, username: true, email: true, role: true, state: true, createdAt: true } as const;

/** Every User, for an Admin: Pending Users first, longest waiting first, then everyone else by username. */
export async function listUsers(actor: SessionUser): Promise<UserListItem[]> {
    assertAdmin(actor);
    // One query, so a User approved meanwhile is listed exactly once.
    const users = (await db.user.findMany({ select: userListSelect, orderBy: { username: 'asc' } })).map(({ createdAt, ...user }) => ({
        ...user,
        createdAt: fromDbDateTime(createdAt)
    }));
    // Wall-clock strings sort in time order. Array.prototype.sort is stable, so Pending Users created at the same
    // time stay in username order.
    const pending = users.filter((user) => user.state === UserState.PENDING).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const others = users.filter((user) => user.state !== UserState.PENDING);
    return [...pending, ...others].map(({ id, username, email, role, state }) => ({ id, username, email, role, state }));
}

/** The outcome of an Approval or rejection that was saved: whether the person was emailed about it, and who they are. */
export type DecisionOutcome = {
    /** False when the email could not be sent: the decision stands, and the Admin has to tell the person another way. */
    notified: boolean;
    username: string;
    email: string;
};

/**
 * Locks a Pending User's row for the rest of the transaction, so a simultaneous approve and reject cannot both act on it.
 * Throws when the User does not exist or is no longer Pending.
 */
async function lockPendingUser(tx: Prisma.TransactionClient, userId: string) {
    const [user] = await tx.$queryRaw<{ id: string; username: string; email: string; state: UserState }[]>`
        SELECT id, username::text AS username, email::text AS email, state::text AS state
        FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    if (!user) {
        throw new UsersError(UsersErrorCode.USER_NOT_FOUND);
    }
    if (user.state !== UserState.PENDING) {
        throw new UsersError(UsersErrorCode.INVALID_USER_STATE);
    }
    return user;
}

/**
 * Emails the person about a decision that is already saved. A failed email does not undo the decision: it is logged and
 * reported in the outcome, so the Admin can tell the person another way.
 */
async function notify(deps: UsersDeps, email: Email, user: { username: string; email: string }): Promise<DecisionOutcome> {
    try {
        await deps.mailer.send(email);
        return { notified: true, username: user.username, email: user.email };
    } catch (error) {
        console.error(`Could not send the ${email.template} email to a User`, error);
        return { notified: false, username: user.username, email: user.email };
    }
}

/**
 * Approval: makes a Pending User Active, then emails the person that they can log in.
 * The email is sent after the change is committed, so it never announces a decision that was not saved, and the row is
 * not kept locked while the mail server answers.
 */
export async function approveUser(deps: UsersDeps, actor: SessionUser, userId: string, now: string): Promise<DecisionOutcome> {
    assertAdmin(actor);
    const user = await db.$transaction(async (tx) => {
        const pending = await lockPendingUser(tx, userId);
        await tx.user.update({ where: { id: pending.id }, data: { state: UserState.ACTIVE, updatedAt: toDbDateTime(now) } });
        return pending;
    });
    return notify(
        deps,
        { to: user.email, template: 'user-approved', variables: { username: user.username, loginLink: `${deps.appUrl}/login` } },
        user
    );
}

/**
 * Rejection: deletes a Pending User, then emails the person that they were not approved.
 * The email is sent after the delete is committed, so it never announces a decision that was not saved, and the row is
 * not kept locked while the mail server answers.
 */
export async function rejectUser(deps: UsersDeps, actor: SessionUser, userId: string): Promise<DecisionOutcome> {
    assertAdmin(actor);
    const user = await db.$transaction(async (tx) => {
        const pending = await lockPendingUser(tx, userId);
        await tx.user.delete({ where: { id: pending.id } });
        return pending;
    });
    return notify(deps, { to: user.email, template: 'user-rejected', variables: { username: user.username } }, user);
}
