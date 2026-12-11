import type { UNEXPECTED } from '../run-action';
import type { AuthErrorCode } from './auth.errors';

/** The translation key of a refused or failed auth action. */
export function authErrorKey(error: AuthErrorCode | typeof UNEXPECTED): string {
    return `auth.errors.${error}`;
}
