import { errorKeyFor } from '../error-key';
import type { ProfileErrorCode } from './profile.errors';

/** The translation key of a refused or failed change on the Profile page. */
export const profileErrorKey = errorKeyFor<ProfileErrorCode>('profile');
