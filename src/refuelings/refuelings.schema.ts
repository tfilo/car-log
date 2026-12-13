// Validation shared by the Tankovanie page (browser) and the Refueling server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { translated } from '../auth/auth.schema';
import { isWallClockDateTime } from '../calendar-date';
import { Fuel } from '../generated/prisma/enums';
import { vehicleIdSchema } from '../vehicles/vehicles.schema';
import { unitPrice } from './unit-price';

/** Names one of the User's Refuelings. */
export const refuelingIdSchema = z.object({ refuelingId: z.uuid({ error: translated('validation.refueling.id.invalid') }) });

/**
 * A number the User types: spaces (such as those between thousands) are dropped and a decimal comma becomes a dot, so
 * both `1 065,2` and `1065.2` are read as `1065.2`. Anything that does not then match `pattern` is refused.
 */
const typedNumber = (pattern: RegExp, invalidKey: string) =>
    z
        .string({ error: translated('validation.required') })
        .transform((value) => value.replace(/\s/g, '').replace(',', '.'))
        .pipe(
            z
                .string()
                .min(1, { error: translated('validation.required'), abort: true })
                .regex(pattern, { error: translated(invalidKey) })
        );

/** More than 0 and up to 99 999.999, with up to 3 decimals: `numeric(8,3)`. */
const amountSchema = typedNumber(/^\d{1,5}(\.\d{1,3})?$/, 'validation.refueling.amount.invalid').refine(
    (value) => !/^0+(\.0+)?$/.test(value),
    { error: translated('validation.refueling.amount.invalid') }
);

/** 0 or more and up to 99 999 999.99 EUR, with up to 2 decimals: `numeric(10,2)`. */
const totalCostSchema = typedNumber(/^\d{1,8}(\.\d{1,2})?$/, 'validation.refueling.totalCost.invalid');

/** An Odometer reading in whole km, up to 9 999 999. */
const odometerSchema = typedNumber(/^\d{1,7}$/, 'validation.refueling.odometer.invalid').transform(Number);

/** A wall-clock date and time `YYYY-MM-DDTHH:mm:ss` (ADR-0001). */
const dateTimeSchema = z
    .string({ error: translated('validation.required') })
    .min(1, { error: translated('validation.required'), abort: true })
    .refine(isWallClockDateTime, { error: translated('validation.refueling.dateTime.invalid') });

const fuelSchema = z.enum(Fuel, { error: translated('validation.vehicle.fuels.invalid') });

/**
 * A Refueling as the User enters it to add or edit it: the form's values, with the numbers as typed. The server
 * functions take the same values and validate them again. Amounts and costs stay decimal strings, never floats.
 */
export const refuelingSchema = z.object({
    fuel: fuelSchema,
    amount: amountSchema,
    totalCost: totalCostSchema,
    odometer: odometerSchema,
    dateTime: dateTimeSchema,
    fullTank: z.boolean(),
    missed: z.boolean()
});

/** A new Refueling for one of the User's Vehicles. */
export const createRefuelingSchema = vehicleIdSchema.extend(refuelingSchema.shape);

/** New values for one of the User's Refuelings. Its Vehicle stays the same. */
export const updateRefuelingSchema = refuelingIdSchema.extend(refuelingSchema.shape);

/** The largest page of Refuelings the list asks for. */
export const MAX_PAGE_SIZE = 100;

/** One page of a Vehicle's Refuelings, newest first: of every Fuel, or of one. `page` counts from 0. */
export const listRefuelingsSchema = vehicleIdSchema.extend({
    page: z.int().min(0),
    pageSize: z.int().min(1).max(MAX_PAGE_SIZE),
    fuel: fuelSchema.nullable()
});

/**
 * The Tankovanie page's URL: the selected Vehicle, shared with the later Výdavky and Štatistiky pages. A missing or
 * malformed id selects the User's first Vehicle.
 */
export const refuelingsSearchSchema = z.object({ vehicleId: z.uuid().optional().catch(undefined) });

/** A Refueling as the form holds it and the server functions receive it. */
export type RefuelingFormValues = z.input<typeof refuelingSchema>;
/** A Refueling after validation: numbers normalised, the Odometer reading as a number. */
export type RefuelingInput = z.output<typeof refuelingSchema>;
/** One page of the list, as the server function receives it. */
export type RefuelingsPageRequest = z.output<typeof listRefuelingsSchema>;

/** The Unit price of a total cost and an amount as the User types them, shown live in the form. Null until both are valid. */
export function typedUnitPrice(totalCost: string, amount: string): string | null {
    const cost = totalCostSchema.safeParse(totalCost);
    const parsedAmount = amountSchema.safeParse(amount);
    return cost.success && parsedAmount.success ? unitPrice(cost.data, parsedAmount.data) : null;
}
