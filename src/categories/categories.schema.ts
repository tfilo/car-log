// Validation shared by the Categories section of the vehicle edit page (browser) and the Category server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { translated } from '../auth/auth.schema';
import { vehicleIdSchema } from '../vehicles/vehicles.schema';

/** Names one of the User's Categories. */
export const categoryIdSchema = z.object({ categoryId: z.uuid({ error: translated('validation.category.id.invalid') }) });

/** The longest Service interval distance, in km. */
export const MAX_SERVICE_INTERVAL_KM = 999_999;
/** The longest Service interval time, in months: 20 years. */
export const MAX_SERVICE_INTERVAL_MONTHS = 240;

/**
 * A whole number from 1 to `max` that the User may leave empty, which gives null. Spaces (such as those between
 * thousands) are dropped, so `15 000` is read as 15000. Anything else, a value that is not text included, is refused.
 */
const optionalWholeNumber = (max: number, invalidKey: string) =>
    z
        .string({ error: translated(invalidKey) })
        .transform((value) => value.replace(/\s/g, ''))
        .pipe(
            z.string().refine((value) => value === '' || (/^\d{1,7}$/.test(value) && Number(value) >= 1 && Number(value) <= max), {
                error: translated(invalidKey)
            })
        )
        .transform((value) => (value === '' ? null : Number(value)));

/**
 * A Category as the User enters it to add or edit it: its name, trimmed, up to 64 characters, and its optional Service
 * interval in km and in months, as typed, with `''` for a part left empty.
 */
export const categorySchema = z.object({
    name: z
        .string({ error: translated('validation.required') })
        .trim()
        .min(1, { error: translated('validation.required') })
        .max(64, { error: translated('validation.category.name.tooLong') }),
    serviceIntervalKm: optionalWholeNumber(MAX_SERVICE_INTERVAL_KM, 'validation.category.serviceIntervalKm.invalid'),
    serviceIntervalMonths: optionalWholeNumber(MAX_SERVICE_INTERVAL_MONTHS, 'validation.category.serviceIntervalMonths.invalid')
});

/** A new Category for one of the User's Vehicles. */
export const createCategorySchema = vehicleIdSchema.extend(categorySchema.shape);

/** New values for one of the User's Categories. */
export const updateCategorySchema = categoryIdSchema.extend(categorySchema.shape);

/** A Category as the form holds it. */
export type CategoryFormValues = z.input<typeof categorySchema>;
/** A Category after validation: its name trimmed, and each part of its Service interval a number or null. */
export type CategoryInput = z.output<typeof categorySchema>;
