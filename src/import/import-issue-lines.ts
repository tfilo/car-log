import type { TFunction } from 'i18next';
import { vehicleName } from '../vehicles/vehicle-name';
import type { ImportIssue } from './import-check';

/** Where a problem is in the file, such as `Vozidlo 2 (Škoda Fabia), tankovanie 3, pole amount`. */
function issueLocation(t: TFunction, issue: ImportIssue, vehicleNames: readonly (string | null)[]): string {
    const field = issue.field === null ? [] : [t('import.where.field', { field: issue.field })];
    if (issue.vehicle === null) {
        return [t('import.where.file'), ...field].join(', ');
    }
    const number = issue.vehicle + 1;
    const name = vehicleNames[issue.vehicle];
    return [
        name ? t('import.where.vehicleNamed', { number, name }) : t('import.where.vehicle', { number }),
        ...(issue.record === null ? [] : [t(`import.where.${issue.record.kind}`, { number: issue.record.index + 1 })]),
        ...field
    ].join(', ');
}

/** The manufacturer and model of each Vehicle in the file, where the file has them, to name the Vehicle a problem is in. */
function vehicleNamesOf(content: string): (string | null)[] {
    let data: unknown;
    try {
        data = JSON.parse(content);
    } catch {
        return [];
    }
    const vehicles: unknown = typeof data === 'object' && data !== null && 'vehicles' in data ? data.vehicles : null;
    if (!Array.isArray(vehicles)) {
        return [];
    }
    return vehicles.map((vehicle: unknown) => {
        const { manufacturer, model } = (typeof vehicle === 'object' && vehicle !== null ? vehicle : {}) as Record<string, unknown>;
        return typeof manufacturer === 'string' && typeof model === 'string' ? vehicleName({ manufacturer, model }).trim() || null : null;
    });
}

/**
 * The problems of a refused Import file as the User reads them, each with its place in the file, such as
 * `Vozidlo 1 (Škoda Fabia), pole colour: Chýba povinné pole.`. `content` is the text of that file, which names its Vehicles.
 */
export function importIssueLines(t: TFunction, issues: readonly ImportIssue[], content: string): string[] {
    const vehicleNames = vehicleNamesOf(content);
    return issues.map((issue) => `${issueLocation(t, issue, vehicleNames)}: ${issue.message}`);
}
