import type { TFunction } from 'i18next';
import { odometerConflictValues } from '../odometer/odometer-conflict-message';
import type { OdometerRecord } from '../odometer/odometer-record';
import type { UNEXPECTED } from '../run-action';
import type { RefuelingsErrorCode } from './refuelings.errors';

/**
 * The translated message of a refused or failed action on Refuelings. An odometer refusal names the record it conflicts
 * with, for example "Musí byť ≥ 50 120 km (tankovanie 1.3.2026 14:05)".
 */
export function refuelingsErrorMessage(t: TFunction, error: RefuelingsErrorCode | typeof UNEXPECTED, conflict?: OdometerRecord): string {
    // Only an odometer refusal names a record.
    return conflict ? t(`refuelings.errors.${error}`, odometerConflictValues(t, conflict)) : t(`refuelings.errors.${error}`);
}
