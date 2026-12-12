import type { UNEXPECTED } from '../run-action';
import type { ProfileErrorCode } from './profile.errors';

/** The translation key of a refused or failed change on the Profile page. */
export function profileErrorKey(error: ProfileErrorCode | typeof UNEXPECTED): string {
    return `profile.errors.${error}`;
}
