// Validation shared by the Vozidlá pages (browser) and the vehicle server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { translated } from '../auth/auth.schema';
import { isCalendarDate } from '../calendar-date';
import { Fuel } from '../generated/prisma/enums';

/** Names one of the User's Vehicles. */
export const vehicleIdSchema = z.object({ vehicleId: z.uuid({ error: translated('validation.vehicleId.invalid') }) });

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

/** A Vehicle's details as the form holds them and the server functions receive them. */
export type VehicleFormValues = z.input<typeof vehicleSchema>;
/** A Vehicle's details after validation: trimmed, with none (null) for each empty optional field. */
export type VehicleInput = z.output<typeof vehicleSchema>;
