// The session cookie of the current request. Server-only: call it from server function handlers.
import { deleteCookie, getCookie, setCookie } from '@tanstack/react-start/server';
import { wallClockNow } from '../date-time.server';
import type { SessionUser } from './auth.types';
import { SESSION_DAYS, resolveSession } from './session.server';

const SESSION_COOKIE = 'session';

const sessionCookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

export function setSessionCookie(token: string) {
    setCookie(SESSION_COOKIE, token, { ...sessionCookieOptions, maxAge: SESSION_DAYS * 24 * 60 * 60 });
}

export function getSessionCookie(): string | undefined {
    return getCookie(SESSION_COOKIE);
}

export function deleteSessionCookie() {
    deleteCookie(SESSION_COOKIE, sessionCookieOptions);
}

/**
 * The Active User of the request's session cookie, or null. Each call extends the session to 30 days,
 * in the database and in the cookie; a cookie that no longer opens a session is deleted.
 */
export async function readSessionUser(): Promise<SessionUser | null> {
    const token = getSessionCookie();
    if (!token) {
        return null;
    }
    const session = await resolveSession(token, wallClockNow());
    if (!session) {
        deleteSessionCookie();
        return null;
    }
    setSessionCookie(token);
    return session.user;
}
