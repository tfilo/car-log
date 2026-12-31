// Server functions for the Profile page and the email change link. Each one resolves the session where it needs one,
// validates its input with the schema the form uses, calls the profile services with the current wall-clock time, and
// turns a refused change into an error code that the page translates. Their bodies run only on the server.
import { createServerFn } from '@tanstack/react-start';
import { toResult, type ActionResult } from '../action-result';
import { linkTokenSchema } from '../auth/auth.schema';
import type { SessionUser } from '../auth/auth.types';
import { requireSessionUser } from '../auth/require-session-user.server';
import { getSessionCookie } from '../auth/session-cookie.server';
import { getEnv } from '../config/env.server';
import { wallClockNow } from '../wall-clock';
import { getMailer } from '../mail/mailer.server';
import { ProfileError, ProfileErrorCode, isProfileError } from './profile.errors';
import { emailChangeSchema, passwordChangeSchema, usernameChangeSchema } from './profile.schema';
import {
    changePassword,
    changeUsername,
    checkEmailChangeToken,
    confirmEmailChange,
    requestEmailChange,
    type ProfileDeps
} from './profile.server';

/** The outcome of a change on the Profile page: its value, or why it was refused. */
export type ProfileResult<T> = ActionResult<T, ProfileErrorCode>;

function profileDeps(): ProfileDeps {
    return { mailer: getMailer(), appUrl: getEnv().appUrl };
}

/** The logged-in User and their session cookie's token. Without a session the change is refused. */
async function requireSession(): Promise<{ user: SessionUser; token: string }> {
    const user = await requireSessionUser(() => new ProfileError(ProfileErrorCode.UNAUTHENTICATED));
    // The User was found by this cookie, so the request has it.
    return { user, token: getSessionCookie()! };
}

export const changePasswordFn = createServerFn({ method: 'POST' })
    .validator(passwordChangeSchema)
    .handler(({ data }): Promise<ProfileResult<void>> =>
        toResult(isProfileError, async () => {
            const { user, token } = await requireSession();
            await changePassword(user, token, data, wallClockNow());
        })
    );

export const requestEmailChangeFn = createServerFn({ method: 'POST' })
    .validator(emailChangeSchema)
    .handler(({ data }): Promise<ProfileResult<void>> =>
        toResult(isProfileError, async () => requestEmailChange(profileDeps(), (await requireSession()).user, data, wallClockNow()))
    );

export const changeUsernameFn = createServerFn({ method: 'POST' })
    .validator(usernameChangeSchema)
    .handler(({ data }): Promise<ProfileResult<void>> =>
        toResult(isProfileError, async () => changeUsername((await requireSession()).user, data, wallClockNow()))
    );

export const checkEmailChangeTokenFn = createServerFn({ method: 'GET' })
    .validator(linkTokenSchema)
    .handler(({ data }): Promise<ProfileResult<{ email: string }>> =>
        toResult(isProfileError, () => checkEmailChangeToken(data.token, wallClockNow()))
    );

export const confirmEmailChangeFn = createServerFn({ method: 'POST' })
    .validator(linkTokenSchema)
    .handler(({ data }): Promise<ProfileResult<void>> => toResult(isProfileError, () => confirmEmailChange(data.token, wallClockNow())));
