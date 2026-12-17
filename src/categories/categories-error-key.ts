import { errorKeyFor } from '../error-key';
import type { CategoriesErrorCode } from './categories.errors';

/** The translation key of a refused or failed action on Categories. */
export const categoriesErrorKey = errorKeyFor<CategoriesErrorCode>('categories');
