import type { TFunction } from 'i18next';
import { formatDateTime, formatKm } from '../format';
import type { OdometerRecord } from './odometer-record';

/**
 * What an odometer refusal's message says about the record it conflicts with: its reading (`50 120`) and the record
 * itself (`tankovanie 1.3.2026 14:05`), for a message such as "Musí byť ≥ {{odometer}} km ({{record}})".
 */
export function odometerConflictValues(t: TFunction, conflict: OdometerRecord): { odometer: string; record: string } {
    return {
        odometer: formatKm(conflict.odometer),
        record: t(`odometer.record.${conflict.kind}`, { dateTime: formatDateTime(conflict.dateTime) })
    };
}
