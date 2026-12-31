import type { SessionUser } from './auth.types';
import { readSessionUser } from './session-cookie.server';

/**
 * The logged-in User, for a server function or route that a visitor without a session may not use. Without one it throws
 * what `refusal` makes: the feature's own error, or a route's whole Response, which the framework then sends.
 * Reads the session with `readSessionUser`, which also extends it, so call it once per request.
 */
export async function requireSessionUser(refusal: () => Error | Response): Promise<SessionUser> {
    const user = await readSessionUser();
    if (!user) {
        throw refusal();
    }
    return user;
}
