import type { UNEXPECTED } from '../run-action';
import type { AccountErrorCode } from './accounts.errors';

/** The translation key of a refused or failed accounts action. */
export function accountErrorKey(error: AccountErrorCode | typeof UNEXPECTED): string {
    return `accounts.errors.${error}`;
}
