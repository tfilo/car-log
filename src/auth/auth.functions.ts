// Server functions for Registration, login and sessions. Each one validates its input with the schema the form uses,
// calls the auth services with the current wall-clock time, and turns a refused operation into an error code
// that the page translates. Their bodies run only on the server.
import { createServerFn } from '@tanstack/react-start';
import { deleteCookie, getCookie, setCookie } from '@tanstack/react-start/server';
import { getEnv } from '../config/env.server';
import { wallClockNow } from '../date-time.server';
import { getMailer } from '../mail/mailer.server';
import { loginSchema, registrationCompleteSchema, registrationStartSchema, registrationTokenSchema } from './auth.schema';
import { isAuthError, type AuthErrorCode } from './auth.errors';
import type { SessionUser } from './auth.types';
import { checkRegistrationToken, completeRegistration, startRegistration, type RegistrationDeps } from './registration.server';
import { SESSION_DAYS, login, logout, resolveSession } from './session.server';

/** The outcome of an auth action: its value, or why it was refused. */
export type AuthResult<T = undefined> = { ok: true; value: T } | { ok: false; error: AuthErrorCode };

const SESSION_COOKIE = 'session';

const sessionCookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

function setSessionCookie(token: string) {
    setCookie(SESSION_COOKIE, token, { ...sessionCookieOptions, maxAge: SESSION_DAYS * 24 * 60 * 60 });
}

function registrationDeps(): RegistrationDeps {
    const env = getEnv();
    return { mailer: getMailer(), registrationEnabled: env.registrationEnabled, appUrl: env.appUrl };
}

/** Runs an auth service call, returning a refusal as a result and letting any other error through. */
async function toResult<T>(action: () => Promise<T>): Promise<AuthResult<T>> {
    try {
        return { ok: true, value: await action() };
    } catch (error) {
        if (isAuthError(error)) {
            return { ok: false, error: error.code };
        }
        throw error;
    }
}

/** The logged-in User, or null. Each call extends the session to 30 days, in the database and in the cookie. */
export const getCurrentUser = createServerFn({ method: 'GET' }).handler(async (): Promise<SessionUser | null> => {
    const token = getCookie(SESSION_COOKIE);
    if (!token) {
        return null;
    }
    const session = await resolveSession(token, wallClockNow());
    if (!session) {
        deleteCookie(SESSION_COOKIE, sessionCookieOptions);
        return null;
    }
    setSessionCookie(token);
    return session.user;
});

export const getRegistrationEnabled = createServerFn({ method: 'GET' }).handler(() => getEnv().registrationEnabled);

export const loginFn = createServerFn({ method: 'POST' })
    .validator(loginSchema)
    .handler(({ data }) =>
        toResult(async () => {
            const { token } = await login(data, wallClockNow());
            setSessionCookie(token);
            return undefined;
        })
    );

export const logoutFn = createServerFn({ method: 'POST' }).handler(async () => {
    const token = getCookie(SESSION_COOKIE);
    if (token) {
        await logout(token);
    }
    deleteCookie(SESSION_COOKIE, sessionCookieOptions);
});

export const startRegistrationFn = createServerFn({ method: 'POST' })
    .validator(registrationStartSchema)
    .handler(({ data }) => toResult(() => startRegistration(registrationDeps(), data, wallClockNow())));

export const checkRegistrationTokenFn = createServerFn({ method: 'GET' })
    .validator(registrationTokenSchema)
    .handler(({ data }) => toResult(() => checkRegistrationToken(registrationDeps(), data.token, wallClockNow())));

export const completeRegistrationFn = createServerFn({ method: 'POST' })
    .validator(registrationCompleteSchema)
    .handler(({ data }) =>
        toResult(async () => {
            const user = await completeRegistration(registrationDeps(), data, wallClockNow());
            return { state: user.state };
        })
    );
