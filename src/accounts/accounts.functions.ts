// Server functions for the Admin's Používatelia page. Each one resolves the session, validates its input with the shared
// schema, calls the accounts services with the current wall-clock time, and turns a refused operation into an error code
// that the page translates. Their bodies run only on the server.
import { createServerFn } from '@tanstack/react-start';
import { toResult, type ActionResult } from '../action-result';
import type { SessionUser } from '../auth/auth.types';
import { readSessionUser } from '../auth/session-cookie.server';
import { getEnv } from '../config/env.server';
import { wallClockNow } from '../date-time.server';
import { getMailer } from '../mail/mailer.server';
import { AccountError, AccountErrorCode, isAccountError } from './accounts.errors';
import { userIdSchema } from './accounts.schema';
import { approveUser, listUsers, rejectUser, type AccountsDeps, type UserListItem } from './accounts.server';

/** The outcome of an accounts action: its value, or why it was refused. */
export type AccountResult<T> = ActionResult<T, AccountErrorCode>;

function accountsDeps(): AccountsDeps {
    return { mailer: getMailer(), appUrl: getEnv().appUrl };
}

/** The logged-in User acting on accounts. Without a session the request is refused like any non-Admin's. */
async function requireActor(): Promise<SessionUser> {
    const user = await readSessionUser();
    if (!user) {
        throw new AccountError(AccountErrorCode.FORBIDDEN);
    }
    return user;
}

export const listUsersFn = createServerFn({ method: 'GET' }).handler((): Promise<AccountResult<UserListItem[]>> =>
    toResult(isAccountError, async () => listUsers(await requireActor()))
);

export const approveUserFn = createServerFn({ method: 'POST' })
    .validator(userIdSchema)
    .handler(({ data }): Promise<AccountResult<void>> =>
        toResult(isAccountError, async () => approveUser(accountsDeps(), await requireActor(), data.userId, wallClockNow()))
    );

export const rejectUserFn = createServerFn({ method: 'POST' })
    .validator(userIdSchema)
    .handler(({ data }): Promise<AccountResult<void>> =>
        toResult(isAccountError, async () => rejectUser(accountsDeps(), await requireActor(), data.userId))
    );
