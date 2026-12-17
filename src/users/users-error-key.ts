import { errorKeyFor } from '../error-key';
import type { UsersErrorCode } from './users.errors';

/** The translation key of a refused or failed action on Users. */
export const usersErrorKey = errorKeyFor<UsersErrorCode>('users');
