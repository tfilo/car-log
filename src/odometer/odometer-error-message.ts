import type { TFunction } from 'i18next';
import { errorKeyFor } from '../error-key';
import type { UNEXPECTED } from '../run-action';
import { odometerConflictValues } from './odometer-conflict-message';
import type { OdometerRecord } from './odometer-record';

/**
 * Makes the error-message function of a module whose records have an Odometer reading: the translated message of a
 * refused or failed action. An odometer refusal names the record it conflicts with, for example
 * "Musí byť ≥ 50 120 km (tankovanie 1.3.2026 14:05)". The prefix is the module's namespace in the translations.
 */
export function odometerErrorMessageFor<Code extends string>(
    prefix: string
): (t: TFunction, error: Code | typeof UNEXPECTED, conflict?: OdometerRecord) => string {
    const errorKey = errorKeyFor<Code>(prefix);
    // Only an odometer refusal names a record.
    return (t, error, conflict) => (conflict ? t(errorKey(error), odometerConflictValues(t, conflict)) : t(errorKey(error)));
}
