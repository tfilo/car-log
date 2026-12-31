import { errorKeyFor } from '../error-key';
import type { ImportErrorCode } from './import.errors';

/** The translation key of a refused or failed Import. */
export const importErrorKey = errorKeyFor<ImportErrorCode>('import');
