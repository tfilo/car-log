import { errorKeyFor } from '../error-key';
import type { AuthErrorCode } from './auth.errors';

/** The translation key of a refused or failed auth action. */
export const authErrorKey = errorKeyFor<AuthErrorCode>('auth');
