// Validation shared by the Categories section of the vehicle edit page (browser) and the Category server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { translated } from '../auth/auth.schema';
import { vehicleIdSchema } from '../vehicles/vehicles.schema';

/** Names one of the User's Categories. */
export const categoryIdSchema = z.object({ categoryId: z.uuid({ error: translated('validation.category.id.invalid') }) });

/** A Category as the User enters it to add or rename it: its name, trimmed, up to 64 characters. */
export const categorySchema = z.object({
    name: z
        .string({ error: translated('validation.required') })
        .trim()
        .min(1, { error: translated('validation.required') })
        .max(64, { error: translated('validation.category.name.tooLong') })
});

/** A new Category for one of the User's Vehicles. */
export const createCategorySchema = vehicleIdSchema.extend(categorySchema.shape);

/** A new name for one of the User's Categories. */
export const renameCategorySchema = categoryIdSchema.extend(categorySchema.shape);

/** A Category as the form holds it. */
export type CategoryFormValues = z.input<typeof categorySchema>;
/** A Category after validation: its name trimmed. */
export type CategoryInput = z.output<typeof categorySchema>;
