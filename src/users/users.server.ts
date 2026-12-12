import { randomBytes } from 'node:crypto';
import type { SessionUser } from '../auth/auth.types';
import { hashPassword } from '../auth/password.server';
import { sendPasswordResetLink } from '../auth/password-reset.server';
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

type LockedUser = { id: string; username: string; email: string; role: Role; state: UserState };

/**
 * Locks a User's row for the rest of the transaction, so two Admins cannot act on the same User at once.
 * Throws when the User does not exist, or when given `state` and the User is no longer in it.
 */
async function lockUser(tx: Prisma.TransactionClient, userId: string, state?: UserState): Promise<LockedUser> {
    const [user] = await tx.$queryRaw<LockedUser[]>`
        SELECT id, username::text AS username, email::text AS email, role::text AS role, state::text AS state
        FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    if (!user) {
        throw new UsersError(UsersErrorCode.USER_NOT_FOUND);
    }
    if (state !== undefined && user.state !== state) {
        throw new UsersError(UsersErrorCode.INVALID_USER_STATE);
    }
    return user;
}

/** Locks a Pending User's row, so a simultaneous approve and reject cannot both act on it. */
function lockPendingUser(tx: Prisma.TransactionClient, userId: string): Promise<LockedUser> {
    return lockUser(tx, userId, UserState.PENDING);
}

/**
 * Serialises every change that could take away an Active Admin, so two Admins disabling or demoting each other at once
 * cannot both succeed and leave the app without one. Held until the transaction ends.
 */
async function lockAdmins(tx: Prisma.TransactionClient): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('car-log:admins'))`;
}

/** Refuses a change that takes the User out of the Active Admins when they are the last one. */
async function assertNotLastActiveAdmin(tx: Prisma.TransactionClient, user: LockedUser): Promise<void> {
    if (user.role !== Role.ADMIN || user.state !== UserState.ACTIVE) {
        return;
    }
    const others = await tx.user.count({ where: { role: Role.ADMIN, state: UserState.ACTIVE, id: { not: user.id } } });
    if (others === 0) {
        throw new UsersError(UsersErrorCode.LAST_ADMIN);
    }
}

/**
 * Emails the person about a decision that is already saved. A failed email does not undo the decision: it is logged and
 * reported in the outcome, so the Admin can tell the person another way.
 */
async function notify(deps: UsersDeps, email: Email, user: { username: string; email: string }): Promise<DecisionOutcome> {
    return notifyBy(() => deps.mailer.send(email), email.template, user);
}

/** Runs a send that follows a saved change. A failure is logged and reported in the outcome instead of thrown. */
async function notifyBy(send: () => Promise<void>, template: string, user: { username: string; email: string }): Promise<DecisionOutcome> {
    try {
        await send();
        return { notified: true, username: user.username, email: user.email };
    } catch (error) {
        console.error(`Could not send the ${template} email to a User`, error);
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

/** What an Admin enters to create a User. */
export type NewUser = { email: string; username: string; role: Role };

/**
 * Creates an Active User with the given Role, then emails them the same password reset link as "Zabudnuté heslo",
 * so they set their own password. The Admin never sets or sees it.
 * The email is sent after the User is committed. If it fails, the User stays and the outcome says they were not
 * notified: they can ask for a new link with "Zabudnuté heslo".
 */
export async function createUser(deps: UsersDeps, actor: SessionUser, input: NewUser, now: string): Promise<DecisionOutcome> {
    assertAdmin(actor);
    // A hash of a random secret nobody knows, so no password logs in until the User sets one, and a login attempt
    // takes as long as for any other User.
    const passwordHash = await hashPassword(randomBytes(32).toString('hex'));

    const user = await db.$transaction(async (tx) => {
        // The same lock as Registration, so a User created at the same time with the same username or email is refused here
        // rather than failing on the unique constraint.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('car-log:create-user'))`;
        // username and email are citext, so these matches ignore letter case.
        if (await tx.user.findUnique({ where: { username: input.username }, select: { id: true } })) {
            throw new UsersError(UsersErrorCode.USERNAME_TAKEN);
        }
        if (await tx.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
            throw new UsersError(UsersErrorCode.EMAIL_TAKEN);
        }
        return tx.user.create({
            data: {
                username: input.username,
                email: input.email,
                passwordHash,
                role: input.role,
                state: UserState.ACTIVE,
                createdAt: toDbDateTime(now),
                updatedAt: toDbDateTime(now)
            },
            select: { id: true, username: true, email: true }
        });
    });
    return notifyBy(() => sendPasswordResetLink(deps, user, now), 'password-reset', user);
}

/**
 * Makes an Active User Disabled and ends all of their sessions, in one transaction, so they are logged out at once.
 * Their data is kept. The last Active Admin cannot be disabled, not even by themselves.
 */
export async function disableUser(actor: SessionUser, userId: string, now: string): Promise<void> {
    assertAdmin(actor);
    await db.$transaction(async (tx) => {
        await lockAdmins(tx);
        const user = await lockUser(tx, userId, UserState.ACTIVE);
        await assertNotLastActiveAdmin(tx, user);
        await tx.user.update({ where: { id: user.id }, data: { state: UserState.DISABLED, updatedAt: toDbDateTime(now) } });
        await tx.session.deleteMany({ where: { userId: user.id } });
    });
}

/** Makes a Disabled User Active again, so they can log in. A Pending User is approved instead. */
export async function enableUser(actor: SessionUser, userId: string, now: string): Promise<void> {
    assertAdmin(actor);
    await db.$transaction(async (tx) => {
        const user = await lockUser(tx, userId, UserState.DISABLED);
        await tx.user.update({ where: { id: user.id }, data: { state: UserState.ACTIVE, updatedAt: toDbDateTime(now) } });
    });
}

/**
 * Changes a User's Role between User and Admin. A Pending User is approved first. The last Active Admin cannot be made
 * a User, not even by themselves. Their open sessions see the new Role on their next request.
 */
export async function changeUserRole(actor: SessionUser, userId: string, role: Role, now: string): Promise<void> {
    assertAdmin(actor);
    await db.$transaction(async (tx) => {
        await lockAdmins(tx);
        const user = await lockUser(tx, userId);
        if (user.state === UserState.PENDING) {
            throw new UsersError(UsersErrorCode.INVALID_USER_STATE);
        }
        if (role !== Role.ADMIN) {
            await assertNotLastActiveAdmin(tx, user);
        }
        await tx.user.update({ where: { id: user.id }, data: { role, updatedAt: toDbDateTime(now) } });
    });
}

/**
 * Permanently deletes a Disabled User and, through the database's cascading deletes, everything they own.
 * The Admin confirms by typing the User's username exactly. An Active User must be disabled first, and a Pending one
 * is rejected instead.
 */
export async function deleteUser(actor: SessionUser, userId: string, confirmationUsername: string): Promise<void> {
    assertAdmin(actor);
    await db.$transaction(async (tx) => {
        const user = await lockUser(tx, userId, UserState.DISABLED);
        if (confirmationUsername !== user.username) {
            throw new UsersError(UsersErrorCode.USERNAME_MISMATCH);
        }
        await tx.user.delete({ where: { id: user.id } });
    });
}
