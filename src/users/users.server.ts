import { randomBytes } from 'node:crypto';
import type { SessionUser } from '../auth/auth.types';
import { hashPassword } from '../auth/password.server';
import { sendPasswordLink } from '../auth/password-reset.server';
import { db } from '../db.server';
import { fromDbDateTime, toDbDateTime } from '../date-time.server';
import { Role, UserState, type Prisma } from '../generated/prisma/client';
import type { Mailer } from '../mail/mailer.types';
import { deletePictures } from '../vehicles/vehicle-picture.server';
import { UsersError, UsersErrorCode } from './users.errors';
import { lockAndFindTakenIdentity } from './user-identity.server';
import type { CreateUserInput } from './users.schema';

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

/** Who an email about a saved change goes to. */
type NotifiedUser = { username: string; email: string };

/**
 * The outcome of a saved change the person is emailed about (an Approval, a rejection or a created User): whether the
 * email was sent, and who they are.
 */
export type NotifiedOutcome = NotifiedUser & {
    /** False when the email could not be sent: the change stands, and the Admin has to tell the person another way. */
    notified: boolean;
};

type LockedUser = { id: string; username: string; email: string; role: Role; state: UserState; hasPassword: boolean };

/**
 * Locks a User's row for the rest of the transaction, so two Admins cannot act on the same User at once.
 * Throws when the User does not exist, or when given `state` and the User is no longer in it.
 */
async function lockUser(tx: Prisma.TransactionClient, userId: string, state?: UserState): Promise<LockedUser> {
    const [user] = await tx.$queryRaw<LockedUser[]>`
        SELECT id, username::text AS username, email::text AS email, role::text AS role, state::text AS state,
            "passwordSetAt" IS NOT NULL AS "hasPassword"
        FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    if (!user) {
        throw new UsersError(UsersErrorCode.USER_NOT_FOUND);
    }
    if (state !== undefined && user.state !== state) {
        throw new UsersError(UsersErrorCode.INVALID_USER_STATE);
    }
    return user;
}

/**
 * Serialises every change that could take away an Active Admin, so two Admins disabling or demoting each other at once
 * cannot both succeed and leave the app without one. Held until the transaction ends.
 */
async function lockAdmins(tx: Prisma.TransactionClient): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('car-log:admins'))`;
}

/**
 * Refuses a change that takes the User out of the Active Admins when they are the last one.
 * Only an Admin who has set a password counts: one an Admin just created cannot log in until they act on their email,
 * which may never happen, so they cannot be the one left to manage the app.
 */
async function assertNotLastActiveAdmin(tx: Prisma.TransactionClient, user: LockedUser): Promise<void> {
    if (user.role !== Role.ADMIN || user.state !== UserState.ACTIVE || !user.hasPassword) {
        return;
    }
    const others = await tx.user.count({
        where: { role: Role.ADMIN, state: UserState.ACTIVE, passwordSetAt: { not: null }, id: { not: user.id } }
    });
    if (others === 0) {
        throw new UsersError(UsersErrorCode.LAST_ADMIN);
    }
}

/**
 * Emails the person about a change that is already saved. A failed email does not undo the change: it is logged and
 * reported in the outcome, so the Admin can tell the person another way.
 */
async function notify<T extends string>(user: NotifiedUser, template: T, send: (template: T) => Promise<void>): Promise<NotifiedOutcome> {
    try {
        await send(template);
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
export async function approveUser(deps: UsersDeps, actor: SessionUser, userId: string, now: string): Promise<NotifiedOutcome> {
    assertAdmin(actor);
    const user = await db.$transaction(async (tx) => {
        // The row lock lets only one of a simultaneous approve and reject act on the User.
        const pending = await lockUser(tx, userId, UserState.PENDING);
        await tx.user.update({ where: { id: pending.id }, data: { state: UserState.ACTIVE, updatedAt: toDbDateTime(now) } });
        return pending;
    });
    return notify(user, 'user-approved', (template) =>
        deps.mailer.send({ to: user.email, template, variables: { username: user.username, loginLink: `${deps.appUrl}/login` } })
    );
}

/**
 * Rejection: deletes a Pending User, then emails the person that they were not approved.
 * The email is sent after the delete is committed, so it never announces a decision that was not saved, and the row is
 * not kept locked while the mail server answers.
 */
export async function rejectUser(deps: UsersDeps, actor: SessionUser, userId: string): Promise<NotifiedOutcome> {
    assertAdmin(actor);
    const user = await db.$transaction(async (tx) => {
        const pending = await lockUser(tx, userId, UserState.PENDING);
        await tx.user.delete({ where: { id: pending.id } });
        return pending;
    });
    return notify(user, 'user-rejected', (template) =>
        deps.mailer.send({ to: user.email, template, variables: { username: user.username } })
    );
}

/**
 * Creates an Active User with the given Role, then emails them that a User was created for them, with a link to set
 * their own password: the same single-use link as "Zabudnuté heslo", but valid for longer. The Admin never sets or
 * sees the password. Until it is set the User does not count as an Active Admin, even when their Role is Admin.
 * The email is sent after the User is committed. If it fails, or the link expires, the User stays and can ask for a new
 * link with "Zabudnuté heslo"; the outcome says whether they were notified.
 */
export async function createUser(deps: UsersDeps, actor: SessionUser, input: CreateUserInput, now: string): Promise<NotifiedOutcome> {
    assertAdmin(actor);
    // A hash of a random secret nobody knows, so no password logs in until the User sets one, and a login attempt
    // takes as long as for any other User.
    const passwordHash = await hashPassword(randomBytes(32).toString('hex'));

    const user = await db.$transaction(async (tx) => {
        // The same lock as Registration, so a User created at the same time with the same username or email is refused here
        // rather than failing on the unique constraint.
        const taken = await lockAndFindTakenIdentity(tx, input);
        if (taken) {
            throw new UsersError(UsersErrorCode[taken]);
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
    return notify(user, 'user-created', (template) => sendPasswordLink(deps, user, template, now));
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
 * Permanently deletes a Disabled User and, through the database's cascading deletes, everything they own. The picture
 * files of their Vehicles are deleted once the deletion is committed. The Admin confirms by typing the User's username exactly. An Active User must be disabled first, and a Pending one
 * is rejected instead.
 */
export async function deleteUser(actor: SessionUser, userId: string, confirmationUsername: string): Promise<void> {
    assertAdmin(actor);
    const pictureIds = await db.$transaction(async (tx) => {
        const user = await lockUser(tx, userId, UserState.DISABLED);
        if (confirmationUsername !== user.username) {
            throw new UsersError(UsersErrorCode.USERNAME_MISMATCH);
        }
        // Deleting the Vehicles here, rather than through the cascade, returns their pictures, including one that a
        // picture change still in progress sets just before.
        const vehicles = await tx.$queryRaw<{ pictureId: string | null }[]>`
            DELETE FROM "Vehicle" WHERE "userId" = ${user.id}::uuid RETURNING "pictureId"`;
        await tx.user.delete({ where: { id: user.id } });
        return vehicles.map(({ pictureId }) => pictureId);
    });
    await deletePictures(pictureIds);
}
