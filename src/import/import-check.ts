// Reads an Import file and checks it against every rule the app keeps for Vehicles, Categories, Refuelings and Expenses. The Import
// only adds new Vehicles, so each one is checked on its own, from the file alone: no stored record can conflict with it.
// Every problem is collected, so the User can fix the whole file at once.
import type { z } from 'zod';
import { odometerConflictValues } from '../odometer/odometer-conflict-message';
import { OdometerRecordKind, type OdometerRecord } from '../odometer/odometer-record';
import { odometerListConflicts } from '../odometer/odometer-rule';
import { i18n } from '../i18n';
import { importFileSchema, importHeaderSchema, type ImportFile, type ImportVehicle } from './import.schema';

/** A record of a Vehicle in the file: its kind and its position in the Vehicle's `refuelings` or `expenses`, from 0. */
export type ImportRecordRef = { kind: OdometerRecordKind; index: number };

/** One problem in an Import file, and where it is. */
export type ImportIssue = {
    /** The Vehicle's position in the file's `vehicles`, from 0, or null for the file as a whole. */
    vehicle: number | null;
    /** The Refueling or Expense of that Vehicle, or null for the Vehicle itself. */
    record: ImportRecordRef | null;
    /** The field inside it, such as `amount` or `fuels.1`, or null for the whole of it. */
    field: string | null;
    /** What is wrong, translated. */
    message: string;
};

/** The file's contents when they keep every rule, or every problem they have. */
export type ImportCheck = { ok: true; file: ImportFile } | { ok: false; issues: ImportIssue[] };

const t = i18n.t.bind(i18n);

/** A problem with the file as a whole. */
function fileIssue(message: string): ImportIssue {
    return { vehicle: null, record: null, field: null, message };
}

/** The lists of a Vehicle that hold its records, and the kind of record each holds. */
const RECORD_LISTS: Readonly<Record<'refuelings' | 'expenses', OdometerRecordKind>> = {
    refuelings: OdometerRecordKind.REFUELING,
    expenses: OdometerRecordKind.EXPENSE
};

/** A path inside a Vehicle or a record, such as `fuels.1`, or null for the whole of it. */
function fieldPath(path: readonly PropertyKey[]): string | null {
    return path.length > 0 ? path.map(String).join('.') : null;
}

/** Where a Zod issue is, from its path, such as `vehicles.0.refuelings.2.amount`. */
function issueAt(path: readonly PropertyKey[], message: string): ImportIssue {
    const [list, vehicle, ...inVehicle] = path;
    if (list !== 'vehicles' || typeof vehicle !== 'number') {
        return { vehicle: null, record: null, field: fieldPath(path), message };
    }
    const [records, index, ...inRecord] = inVehicle;
    const kind = records === 'refuelings' || records === 'expenses' ? RECORD_LISTS[records] : undefined;
    if (kind && typeof index === 'number') {
        return { vehicle, record: { kind, index }, field: fieldPath(inRecord), message };
    }
    return { vehicle, record: null, field: fieldPath(inVehicle), message };
}

/**
 * Messages for problems that the schema itself names no message for: an unknown field, a missing one, or a value of the
 * wrong kind where a whole object or list belongs.
 */
const fallbackMessage: z.core.$ZodErrorMap = (issue) => {
    if (issue.code === 'unrecognized_keys') {
        return t('import.validation.unknownFields', { fields: issue.keys.join(', ') });
    }
    if (issue.code === 'invalid_type') {
        return issue.input === undefined ? t('import.validation.missing') : t('import.validation.object');
    }
    return t('import.validation.invalid');
};

function schemaIssues(error: z.ZodError): ImportIssue[] {
    return error.issues.map((issue) => issueAt(issue.path, issue.message));
}

/** A record with an Odometer reading, for the Vehicle's odometer history, and where it is in the file. */
type HistoryRecord = OdometerRecord & { ref: ImportRecordRef };

/** The Vehicle's odometer history: its Refuelings, then its Expenses that have a reading, in the order of the file. */
function odometerHistory(vehicle: ImportVehicle): HistoryRecord[] {
    const refuelings = vehicle.refuelings.map(({ dateTime, odometer }, index) => ({
        kind: OdometerRecordKind.REFUELING,
        dateTime,
        odometer,
        ref: { kind: OdometerRecordKind.REFUELING, index }
    }));
    const expenses = vehicle.expenses.flatMap(({ dateTime, odometer }, index) =>
        odometer === null
            ? []
            : [{ kind: OdometerRecordKind.EXPENSE, dateTime, odometer, ref: { kind: OdometerRecordKind.EXPENSE, index } }]
    );
    return [...refuelings, ...expenses];
}

/** The records of the Vehicle at `vehicle` that break the order of Odometer readings (see `odometerListConflicts`). */
function odometerIssues(vehicle: number, history: HistoryRecord[]): ImportIssue[] {
    return odometerListConflicts(history).map(({ record, conflict }) => ({
        vehicle,
        record: record.ref,
        field: 'odometer',
        message: t(`import.errors.ODOMETER_${conflict.bound}`, odometerConflictValues(t, conflict.record))
    }));
}

/**
 * What breaks the rules for the Vehicle's Categories: no two share a name, whatever its letter case; each Expense is in
 * one of them; and every Expense in a Category with a distance part of a Service interval has an Odometer reading.
 */
function categoryIssues(vehicle: ImportVehicle, index: number): ImportIssue[] {
    const issues: ImportIssue[] = [];
    const categories = new Map<string, ImportVehicle['categories'][number]>();
    vehicle.categories.forEach((category, categoryIndex) => {
        const key = category.name.toLowerCase();
        if (categories.has(key)) {
            issues.push({
                vehicle: index,
                record: null,
                field: `categories.${categoryIndex}.name`,
                message: t('import.errors.DUPLICATE_CATEGORY')
            });
            return;
        }
        categories.set(key, category);
    });
    vehicle.expenses.forEach((expense, expenseIndex) => {
        const at = { vehicle: index, record: { kind: OdometerRecordKind.EXPENSE, index: expenseIndex } };
        const category = categories.get(expense.category.toLowerCase());
        if (!category) {
            issues.push({ ...at, field: 'category', message: t('import.errors.CATEGORY_NOT_ON_VEHICLE') });
        } else if (category.serviceIntervalKm !== null && expense.odometer === null) {
            issues.push({ ...at, field: 'odometer', message: t('import.errors.ODOMETER_REQUIRED') });
        }
    });
    return issues;
}

/** What breaks the rules for the Vehicle at `index` among its own records. */
function vehicleIssues(vehicle: ImportVehicle, index: number): ImportIssue[] {
    const issues: ImportIssue[] = categoryIssues(vehicle, index);
    const seen = new Set<string>();
    vehicle.refuelings.forEach((refueling, refuelingIndex) => {
        const at = { vehicle: index, record: { kind: OdometerRecordKind.REFUELING, index: refuelingIndex } };
        if (!vehicle.fuels.includes(refueling.fuel)) {
            issues.push({ ...at, field: 'fuel', message: t('import.errors.FUEL_NOT_ON_VEHICLE') });
        }
        const key = `${refueling.fuel} ${refueling.dateTime}`;
        if (seen.has(key)) {
            issues.push({ ...at, field: 'dateTime', message: t('import.errors.DUPLICATE_REFUELING') });
        }
        seen.add(key);
    });
    return [...issues, ...odometerIssues(index, odometerHistory(vehicle))];
}

/** Issues of the file in the order of the file: by Vehicle, then the Vehicle itself, its Refuelings, then its Expenses. */
function byPosition(a: ImportIssue, b: ImportIssue): number {
    const kindOrder = (issue: ImportIssue) => (issue.record === null ? -1 : issue.record.kind === OdometerRecordKind.REFUELING ? 0 : 1);
    return (a.vehicle ?? -1) - (b.vehicle ?? -1) || kindOrder(a) - kindOrder(b) || (a.record?.index ?? 0) - (b.record?.index ?? 0);
}

/** Reads the text of an Import file, and checks it. */
export function checkImportFile(content: string): ImportCheck {
    let data: unknown;
    try {
        data = JSON.parse(content);
    } catch {
        return { ok: false, issues: [fileIssue(t('import.validation.json'))] };
    }
    // A file of another kind or version gets one clear message, rather than one for each field it does not have.
    const header = importHeaderSchema.safeParse(data, { error: () => t('import.validation.format') });
    if (!header.success) {
        return { ok: false, issues: [fileIssue(header.error.issues[0].message)] };
    }
    const parsed = importFileSchema.safeParse(data, { error: fallbackMessage });
    if (!parsed.success) {
        return { ok: false, issues: schemaIssues(parsed.error).sort(byPosition) };
    }
    const issues = parsed.data.vehicles.flatMap(vehicleIssues).sort(byPosition);
    return issues.length > 0 ? { ok: false, issues } : { ok: true, file: parsed.data };
}
