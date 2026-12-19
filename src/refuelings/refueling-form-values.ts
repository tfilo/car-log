import type { Fuel } from '../generated/prisma/enums';
import { toTypedDecimal } from '../format';
import type { RefuelingFormValues } from './refuelings.schema';
import type { RefuelingListItem } from './refuelings.server';

/** The form of a new Refueling: the Vehicle's first Fuel, at the wall-clock `now`, with a Full tank and nothing missed. */
export function newRefuelingFormValues(fuels: Fuel[], now: string): RefuelingFormValues {
    return { fuel: fuels[0], amount: '', totalCost: '', odometer: '', dateTime: now, fullTank: true, missed: false, location: null };
}

/** The form values of a stored Refueling, with its numbers as the User types them (`40,5` rather than `40.500`). */
export function refuelingFormValues(refueling: RefuelingListItem): RefuelingFormValues {
    return {
        fuel: refueling.fuel,
        amount: toTypedDecimal(refueling.amount),
        totalCost: toTypedDecimal(refueling.totalCost),
        odometer: String(refueling.odometer),
        dateTime: refueling.dateTime,
        fullTank: refueling.fullTank,
        missed: refueling.missed,
        location:
            refueling.latitude === undefined || refueling.longitude === undefined
                ? null
                : { latitude: refueling.latitude, longitude: refueling.longitude }
    };
}
