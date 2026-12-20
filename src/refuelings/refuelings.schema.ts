// Validation shared by the Tankovanie page (browser) and the Refueling server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { Fuel } from '../generated/prisma/enums';
import { costSchema, dateTimeSchema, odometerSchema, typedNumber } from '../record-input.schema';
import { vehicleIdSchema } from '../vehicles/vehicles.schema';
import { translated } from '../validation';
import { unitPrice } from './unit-price';

/** Names one of the User's Refuelings. */
export const refuelingIdSchema = z.object({ refuelingId: z.uuid({ error: translated('validation.refueling.id.invalid') }) });

/** The largest amount of one Refueling, in litres or kWh. */
export const MAX_AMOUNT = 2000;
/** The largest total cost of one Refueling, in EUR. */
export const MAX_TOTAL_COST = 10_000;

/** More than 0 and up to `MAX_AMOUNT`, with up to 3 decimals. */
const amountSchema = typedNumber(/^\d{1,4}(\.\d{1,3})?$/, 'validation.refueling.amount.invalid', MAX_AMOUNT).refine(
    (value) => !/^0+(\.0+)?$/.test(value),
    { error: translated('validation.refueling.amount.invalid') }
);

/** A total cost in EUR, up to `MAX_TOTAL_COST`. */
const totalCostSchema = costSchema(MAX_TOTAL_COST, 'validation.refueling.totalCost.invalid');

const locationError = { error: translated('validation.refueling.location.invalid') };

/** A Location: a point on the map, in degrees (WGS 84), latitude north and longitude east. Stored with 6 decimals. */
export const locationSchema = z.object(
    {
        latitude: z.number(locationError).min(-90, locationError).max(90, locationError),
        longitude: z.number(locationError).min(-180, locationError).max(180, locationError)
    },
    locationError
);

/** A Location. */
export type Location = z.output<typeof locationSchema>;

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
    missed: z.boolean(),
    /** The Location, or null when the Refueling has none. */
    location: locationSchema.nullable()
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
