import type { AuthErrorCode } from './auth.errors';
import type { AuthResult } from './auth.functions';

/** A failure that is not a refusal: the server or the network broke. Translated under `auth.errors.UNEXPECTED`. */
export const UNEXPECTED = 'UNEXPECTED';

export type AuthActionOutcome<T> = AuthResult<T> | { ok: false; error: typeof UNEXPECTED };

/** The translation key of a refused or failed auth action. */
export function authErrorKey(error: AuthErrorCode | typeof UNEXPECTED): string {
    return `auth.errors.${error}`;
}

/**
 * Calls an auth server function from a form. A refusal comes back as a result; anything else that goes wrong
 * (mail server down, database error, lost connection) becomes UNEXPECTED, so the form can say so instead of hanging.
 */
export async function runAuthAction<T>(action: () => Promise<AuthResult<T>>): Promise<AuthActionOutcome<T>> {
    try {
        return await action();
    } catch (error) {
        console.error(error);
        return { ok: false, error: UNEXPECTED };
    }
}
