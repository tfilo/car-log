import type { UNEXPECTED } from '../run-action';
import type { CategoriesErrorCode } from './categories.errors';

/** The translation key of a refused or failed action on Categories. */
export function categoriesErrorKey(error: CategoriesErrorCode | typeof UNEXPECTED): string {
    return `categories.errors.${error}`;
}
