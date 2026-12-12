// Server functions for the Admin's Používatelia page. Each one resolves the session, validates its input with the shared
// schema, calls the services that manage Users with the current wall-clock time, and turns a refused operation into an error code
// that the page translates. Their bodies run only on the server.
import { createServerFn } from '@tanstack/react-start';
import { toResult, type ActionResult } from '../action-result';
import type { SessionUser } from '../auth/auth.types';
import { readSessionUser } from '../auth/session-cookie.server';
import { getEnv } from '../config/env.server';
import { wallClockNow } from '../date-time.server';
import { getMailer } from '../mail/mailer.server';
import { UsersError, UsersErrorCode, isUsersError } from './users.errors';
import { createUserSchema, deleteUserSchema, userIdSchema, userRoleSchema } from './users.schema';
import {
    approveUser,
    changeUserRole,
    createUser,
    deleteUser,
    disableUser,
    enableUser,
    listUsers,
    rejectUser,
    type DecisionOutcome,
    type UsersDeps,
    type UserListItem
} from './users.server';

/** The outcome of an action on Users: its value, or why it was refused. */
export type UsersResult<T> = ActionResult<T, UsersErrorCode>;

function usersDeps(): UsersDeps {
    return { mailer: getMailer(), appUrl: getEnv().appUrl };
}

/** The logged-in User acting on other Users. Without a session the request is refused like any non-Admin's. */
async function requireActor(): Promise<SessionUser> {
    const user = await readSessionUser();
    if (!user) {
        throw new UsersError(UsersErrorCode.FORBIDDEN);
    }
    return user;
}

export const listUsersFn = createServerFn({ method: 'GET' }).handler((): Promise<UsersResult<UserListItem[]>> =>
    toResult(isUsersError, async () => listUsers(await requireActor()))
);

export const approveUserFn = createServerFn({ method: 'POST' })
    .validator(userIdSchema)
    .handler(({ data }): Promise<UsersResult<DecisionOutcome>> =>
        toResult(isUsersError, async () => approveUser(usersDeps(), await requireActor(), data.userId, wallClockNow()))
    );

export const rejectUserFn = createServerFn({ method: 'POST' })
    .validator(userIdSchema)
    .handler(({ data }): Promise<UsersResult<DecisionOutcome>> =>
        toResult(isUsersError, async () => rejectUser(usersDeps(), await requireActor(), data.userId))
    );

export const createUserFn = createServerFn({ method: 'POST' })
    .validator(createUserSchema)
    .handler(({ data }): Promise<UsersResult<DecisionOutcome>> =>
        toResult(isUsersError, async () => createUser(usersDeps(), await requireActor(), data, wallClockNow()))
    );

export const disableUserFn = createServerFn({ method: 'POST' })
    .validator(userIdSchema)
    .handler(({ data }): Promise<UsersResult<void>> =>
        toResult(isUsersError, async () => disableUser(await requireActor(), data.userId, wallClockNow()))
    );

export const enableUserFn = createServerFn({ method: 'POST' })
    .validator(userIdSchema)
    .handler(({ data }): Promise<UsersResult<void>> =>
        toResult(isUsersError, async () => enableUser(await requireActor(), data.userId, wallClockNow()))
    );

export const changeUserRoleFn = createServerFn({ method: 'POST' })
    .validator(userRoleSchema)
    .handler(({ data }): Promise<UsersResult<void>> =>
        toResult(isUsersError, async () => changeUserRole(await requireActor(), data.userId, data.role, wallClockNow()))
    );

export const deleteUserFn = createServerFn({ method: 'POST' })
    .validator(deleteUserSchema)
    .handler(({ data }): Promise<UsersResult<void>> =>
        toResult(isUsersError, async () => deleteUser(await requireActor(), data.userId, data.username))
    );
