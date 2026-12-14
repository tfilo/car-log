// Validation shared by the Vozidlá pages (browser) and the vehicle server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { translated } from '../auth/auth.schema';
import { isCalendarDate } from '../calendar-date';
import { Fuel } from '../generated/prisma/enums';

/** Names one of the User's Vehicles. */
export const vehicleIdSchema = z.object({ vehicleId: z.uuid({ error: translated('validation.vehicleId.invalid') }) });

/**
 * The URL of a page that shows one Vehicle at a time (Tankovanie, Výdavky and later Štatistiky): the selected Vehicle,
 * shared by those pages. A missing or malformed id selects the User's first Vehicle.
 */
export const selectedVehicleSearchSchema = z.object({ vehicleId: z.uuid().optional().catch(undefined) });

/** A required text, trimmed of surrounding spaces. */
const requiredText = (max: number, tooLongKey: string) =>
    z
        .string({ error: translated('validation.required') })
        .trim()
        .min(1, { error: translated('validation.required') })
        .max(max, { error: translated(tooLongKey) });

/** An optional text, trimmed of surrounding spaces. Left empty, it is stored as none (null). */
const optionalText = (max: number, tooLongKey: string) =>
    z
        .string()
        .trim()
        .max(max, { error: translated(tooLongKey) })
        .transform((value) => value || null);

/** An optional calendar date `YYYY-MM-DD`. Left empty, it is stored as none (null). */
const optionalDate = z
    .string({ error: translated('validation.vehicle.firstRegistration.invalid') })
    .transform((value) => value || null)
    .refine((value) => value === null || isCalendarDate(value), { error: translated('validation.vehicle.firstRegistration.invalid') });

/** One or more different Fuels from the fixed list. */
const fuelsSchema = z
    .array(z.enum(Fuel, { error: translated('validation.vehicle.fuels.invalid') }), {
        error: translated('validation.vehicle.fuels.required')
    })
    .min(1, { error: translated('validation.vehicle.fuels.required') })
    .refine((fuels) => new Set(fuels).size === fuels.length, { error: translated('validation.vehicle.fuels.duplicate') });

/**
 * A Vehicle's details, as the User enters them to add or edit it: the form's values, with `''` for an empty optional
 * field. The server functions take the same values and validate them again.
 */
export const vehicleSchema = z.object({
    manufacturer: requiredText(64, 'validation.vehicle.manufacturer.tooLong'),
    model: requiredText(64, 'validation.vehicle.model.tooLong'),
    fuels: fuelsSchema,
    firstRegistration: optionalDate,
    licensePlate: optionalText(20, 'validation.vehicle.licensePlate.tooLong'),
    vin: optionalText(32, 'validation.vehicle.vin.tooLong'),
    colour: optionalText(32, 'validation.vehicle.colour.tooLong')
});

/** New details for one of the User's Vehicles. */
export const vehicleUpdateSchema = vehicleIdSchema.extend(vehicleSchema.shape);

/** The largest picture file a User can upload, in bytes. */
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024;

/**
 * The picture formats a User can upload, as browsers state them. Phone photos in HEIF may be named and typed either
 * HEIC or HEIF, so both are offered. The server checks the content again: it decodes any HEIF that holds HEVC and
 * refuses one that holds AVIF.
 */
const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

/** The file picker's hint: the same formats, plus the HEIC and HEIF extensions for browsers that know no type for them. */
export const PICTURE_ACCEPT = [...PICTURE_TYPES, '.heic', '.heif'].join(',');

/** A file a browser gives no type is judged by its name. Browsers that cannot show HEIC often do that. */
const PICTURE_EXTENSION = /\.(jpe?g|png|webp|heic|heif)$/i;

function isPictureFormat(file: File): boolean {
    return file.size > 0 && (file.type === '' ? PICTURE_EXTENSION.test(file.name) : PICTURE_TYPES.includes(file.type));
}

/**
 * A picture the User picked for a Vehicle: JPEG, PNG, WebP or HEIC, up to MAX_PICTURE_BYTES. Only the file's stated type, name and
 * size are checked here; the vehicle services read its content and refuse anything else in the same words.
 */
export const pictureFileSchema = z
    .instanceof(File, { error: translated('validation.vehicle.picture.required') })
    .refine((file) => file.size <= MAX_PICTURE_BYTES, { error: translated('validation.vehicle.picture.tooLarge') })
    .refine(isPictureFormat, { error: translated('validation.vehicle.picture.unsupported') });

/**
 * The FormData of a picture upload: the Vehicle's id and the file. The page always sends both, so anything else is a
 * broken request and throws. The file's size and format are left to the vehicle services, which read its content and
 * refuse a wrong one with a code the page translates.
 */
export function parseVehiclePictureUpload(data: unknown): { vehicleId: string; picture: File } {
    if (!(data instanceof FormData)) {
        throw new TypeError('Expected FormData');
    }
    const { vehicleId } = vehicleIdSchema.parse({ vehicleId: data.get('vehicleId') });
    const picture = data.getAll('picture');
    if (picture.length !== 1 || !(picture[0] instanceof File)) {
        throw new TypeError('Expected exactly one picture file');
    }
    return { vehicleId, picture: picture[0] };
}

/**
 * The id of a Vehicle's profile picture: a UUID that names its files and its URL. It has its own type so that a
 * Vehicle's id, also a UUID, cannot be passed where a picture id belongs.
 */
export const pictureIdSchema = z.uuid().brand<'PictureId'>();

export type PictureId = z.output<typeof pictureIdSchema>;

/** One size of a Vehicle's picture, as the picture route names it: for the edit page, or for the Vozidlá cards. */
export const vehiclePictureParamsSchema = z.object({ pictureId: pictureIdSchema, size: z.enum(['large', 'small']) });

/**
 * The two stored sizes of a picture: large for the edit page, and small for the Vozidlá cards. The configuration sets
 * the most pixels each size's longer side may have, 1200 and 640 by default.
 */
export type PictureSize = z.output<typeof vehiclePictureParamsSchema>['size'];

/** A Vehicle's details as the form holds them and the server functions receive them. */
export type VehicleFormValues = z.input<typeof vehicleSchema>;
/** A Vehicle's details after validation: trimmed, with none (null) for each empty optional field. */
export type VehicleInput = z.output<typeof vehicleSchema>;
