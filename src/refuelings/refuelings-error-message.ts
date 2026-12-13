import type { TFunction } from 'i18next';
import type { OdometerRecord } from '../odometer/odometer-history.server';
import type { UNEXPECTED } from '../run-action';
import { formatDateTime, formatKm } from './refuelings-format';
import { RefuelingsErrorCode } from './refuelings.errors';

/**
 * The translated message of a refused or failed action on Refuelings. An odometer refusal names the record it conflicts
 * with, for example "Musí byť ≥ 50 120 km (tankovanie 1.3.2026 14:05)".
 */
export function refuelingsErrorMessage(t: TFunction, error: RefuelingsErrorCode | typeof UNEXPECTED, conflict?: OdometerRecord): string {
    if ((error === RefuelingsErrorCode.ODOMETER_TOO_LOW || error === RefuelingsErrorCode.ODOMETER_TOO_HIGH) && conflict) {
        return t(`refuelings.errors.${error}`, {
            odometer: formatKm(conflict.odometer),
            record: t(`odometer.record.${conflict.kind}`, { dateTime: formatDateTime(conflict.dateTime) })
        });
    }
    return t(`refuelings.errors.${error}`);
}
