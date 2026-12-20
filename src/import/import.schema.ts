// The Backup file that the Export writes and the Import reads: a User's Vehicles, with their pictures, Categories,
// Refuelings and Expenses, as versioned JSON, documented in docs/backup-format.md. Validated here on the server, where the messages are looked up when a value is validated.
import { z } from 'zod';
import { isCalendarDate, isWallClockDateTime } from '../calendar-date';
import { Fuel } from '../generated/prisma/enums';
import { MAX_SERVICE_INTERVAL_KM, MAX_SERVICE_INTERVAL_MONTHS } from '../categories/categories.schema';
import { COST_PATTERN, MAX_ODOMETER } from '../record-input.schema';
import { i18n } from '../i18n';
import { translated } from '../validation';

/** What the file's `format` says: a file of this kind. */
export const IMPORT_FORMAT = 'car-log-backup';

/** The versions of the format the Import reads. */
export const IMPORT_VERSION = 1;

/** The most bytes in `megabytes` MB, the largest file the Import reads (`BACKUP_MAX_MB`). Its text has at most as many characters. */
export function megabytesToBytes(megabytes: number): number {
    return megabytes * 1024 * 1024;
}

/**
 * The file the User picks on the Profile page: a file of up to `maxMegabytes` MB, the configured `BACKUP_MAX_MB`. Its
 * contents, and its size again, are checked on the server.
 */
export const importFileInputSchema = (maxMegabytes: number) =>
    z
        .instanceof(File, { error: translated('import.validation.fileRequired') })
        .refine((file) => file.size <= megabytesToBytes(maxMegabytes), {
            error: translated('import.validation.fileTooLarge', { max: maxMegabytes })
        });

/** The Import's request: the text of the file the User picked. The server checks it against `BACKUP_MAX_MB`. */
export const importRequestSchema = z.object({ content: z.string() });

/** What every version of the file starts with, checked first so that a file of another kind or version gets one clear message. */
export const importHeaderSchema = z.object({
    format: z.literal(IMPORT_FORMAT, { error: translated('import.validation.format') }),
    version: z.literal(IMPORT_VERSION, { error: translated('import.validation.version') })
});

/**
 * A Zod error option for a value of the wrong kind: it says the field is missing when it is, and otherwise what
 * `key` says belongs there.
 */
const wrongType =
    (key: string) =>
    (issue: { input?: unknown }): string =>
        i18n.t(issue.input === undefined ? 'import.validation.missing' : key);

/** Whether the database can store a text: PostgreSQL text cannot hold the NUL character. */
const storable = (value: string) => !value.includes('\u0000');

/** A required text, trimmed of surrounding spaces, up to `max` characters. */
const requiredText = (max: number) =>
    z
        .string({ error: wrongType('import.validation.text') })
        .trim()
        .min(1, { error: translated('import.validation.required') })
        .max(max, { error: translated('import.validation.tooLong', { max }) })
        .refine(storable, { error: translated('import.validation.nul') });

/** A text that may be null, trimmed of surrounding spaces, up to `max` characters. An empty text is stored as none (null). */
const optionalText = (max: number) =>
    z
        .string({ error: wrongType('import.validation.textOrNull') })
        .trim()
        .max(max, { error: translated('import.validation.tooLong', { max }) })
        .refine(storable, { error: translated('import.validation.nul') })
        .nullable()
        .transform((value) => value || null);

/** A decimal written as text with a dot, such as `"40.50"`, matching `pattern`. */
const decimal = (pattern: RegExp, key: string) => z.string({ error: wrongType(key) }).regex(pattern, { error: translated(key) });

/** More than 0 and up to 99 999.999, with up to 3 decimals: `numeric(8,3)`. */
const amountSchema = decimal(/^\d{1,5}(\.\d{1,3})?$/, 'import.validation.amount').refine((value) => !/^0+(\.0+)?$/.test(value), {
    error: translated('import.validation.amount')
});

/** 0 or more and up to 99 999 999.99, with up to 2 decimals: `numeric(10,2)`. */
const costSchema = decimal(COST_PATTERN, 'import.validation.cost');

/** A whole number of km from 0 to MAX_ODOMETER. */
const odometerSchema = z
    .int({ error: wrongType('import.validation.odometer') })
    .min(0, { error: translated('import.validation.odometer') })
    .max(MAX_ODOMETER, { error: translated('import.validation.odometer') });

/** A wall-clock date and time `YYYY-MM-DDTHH:mm:ss` (ADR-0001). */
const dateTimeSchema = z
    .string({ error: wrongType('import.validation.dateTime') })
    .refine(isWallClockDateTime, { error: translated('import.validation.dateTime') });

const fuelSchema = z.enum(Fuel, { error: wrongType('import.validation.fuel') });

/** Degrees from `-limit` to `limit`, as a JSON number. */
const degrees = (limit: number, key: string) =>
    z
        .number({ error: wrongType(key) })
        .min(-limit, { error: translated(key) })
        .max(limit, { error: translated(key) });

/** A Location in degrees (WGS 84), or null for none. */
const locationSchema = z
    .strictObject({
        latitude: degrees(90, 'import.validation.latitude'),
        longitude: degrees(180, 'import.validation.longitude')
    })
    .nullable();

/** One part of a Service interval: a whole number from 1 to `max`, or null for no such part. */
const serviceIntervalPart = (max: number, key: string) =>
    z
        .int({ error: wrongType(key) })
        .min(1, { error: translated(key) })
        .max(max, { error: translated(key) })
        .nullable();

/** A Category of the Vehicle, with its Service interval. */
const importCategorySchema = z.strictObject({
    name: requiredText(64),
    serviceIntervalKm: serviceIntervalPart(MAX_SERVICE_INTERVAL_KM, 'import.validation.serviceIntervalKm'),
    serviceIntervalMonths: serviceIntervalPart(MAX_SERVICE_INTERVAL_MONTHS, 'import.validation.serviceIntervalMonths')
});

/** The Vehicle's picture as base64 (any format an upload takes), or null for none. Its contents are checked when it is stored. */
const pictureSchema = z.base64({ error: wrongType('import.validation.picture') }).nullable();

/** One time a Fuel was added to the Vehicle. */
const importRefuelingSchema = z.strictObject({
    fuel: fuelSchema,
    amount: amountSchema,
    totalCost: costSchema,
    odometer: odometerSchema,
    dateTime: dateTimeSchema,
    fullTank: z.boolean({ error: wrongType('import.validation.boolean') }),
    missed: z.boolean({ error: wrongType('import.validation.boolean') }),
    location: locationSchema
});

/** A cost other than a Refueling, in one of the Vehicle's Categories, named in `category`. */
const importExpenseSchema = z.strictObject({
    category: requiredText(64),
    price: costSchema,
    odometer: odometerSchema.nullable(),
    dateTime: dateTimeSchema,
    description: optionalText(500)
});

/** A Vehicle with its picture, Fuels, Categories, Refuelings and Expenses. Each becomes a new Vehicle of the User. */
const importVehicleSchema = z.strictObject({
    manufacturer: requiredText(64),
    model: requiredText(64),
    firstRegistration: z
        .string({ error: wrongType('import.validation.date') })
        .refine(isCalendarDate, { error: translated('import.validation.date') })
        .nullable(),
    licensePlate: optionalText(20),
    vin: optionalText(32),
    colour: optionalText(32),
    picture: pictureSchema,
    fuels: z
        .array(fuelSchema, { error: wrongType('import.validation.fuels') })
        .min(1, { error: translated('import.validation.fuels') })
        .refine((fuels) => new Set(fuels).size === fuels.length, { error: translated('import.validation.fuelsDuplicate') }),
    categories: z.array(importCategorySchema, { error: wrongType('import.validation.list') }),
    refuelings: z.array(importRefuelingSchema, { error: wrongType('import.validation.list') }),
    expenses: z.array(importExpenseSchema, { error: wrongType('import.validation.list') })
});

/** The file. */
export const importFileSchema = z.strictObject({
    ...importHeaderSchema.shape,
    vehicles: z
        .array(importVehicleSchema, { error: wrongType('import.validation.list') })
        .min(1, { error: translated('import.validation.noVehicles') })
});

export type ImportFile = z.output<typeof importFileSchema>;
export type ImportVehicle = ImportFile['vehicles'][number];
export type ImportRefueling = ImportVehicle['refuelings'][number];
export type ImportCategory = ImportVehicle['categories'][number];
export type ImportExpense = ImportVehicle['expenses'][number];
