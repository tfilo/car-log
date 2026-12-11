import type { UNEXPECTED } from '../run-action';
import type { UsersErrorCode } from './users.errors';

/** The translation key of a refused or failed action on Users. */
export function usersErrorKey(error: UsersErrorCode | typeof UNEXPECTED): string {
    return `users.errors.${error}`;
}
