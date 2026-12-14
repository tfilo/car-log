// How the Tankovanie page shows Refuelings: numbers the sk-SK way, and dates and times read straight from the
// wall-clock string, never through a `Date` (ADR-0001).
import { isWallClockDateTime } from '../calendar-date';
import type { Fuel } from '../generated/prisma/enums';
import { FUEL_UNIT } from '../vehicles/fuel';

/**
 * A wall-clock date and time `YYYY-MM-DDTHH:mm:ss` as `1.3.2026 14:05`, or as `1.3.2026 14:05:30` when the seconds are
 * not 0: records are unique and ordered to the second, so two in the same minute must be told apart.
 */
export function formatDateTime(value: string): string {
    if (!isWallClockDateTime(value)) {
        throw new Error(`Expected a date and time as YYYY-MM-DDTHH:mm:ss, got "${value}"`);
    }
    const [date, time] = value.split('T');
    const [year, month, day] = date.split('-');
    return `${Number(day)}.${Number(month)}.${year} ${time.endsWith(':00') ? time.slice(0, 5) : time}`;
}

const NBSP = ' ';

const wholeNumber = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 });
const amountNumber = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 3 });
const unitPriceNumber = new Intl.NumberFormat('sk-SK', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const consumptionNumber = new Intl.NumberFormat('sk-SK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const euros = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });

// The stored decimals have at most 8 digits before the dot and 3 after it, which a JS number holds exactly enough to show.

/** A whole number of km, such as `50 120`, without the unit. */
export function formatKm(odometer: number): string {
    return wholeNumber.format(odometer);
}

/** An Odometer reading, such as `50 120 km`. */
export function formatOdometer(odometer: number): string {
    return `${formatKm(odometer)}${NBSP}km`;
}

/** An amount in the Fuel's unit, such as `40,5 l`. */
export function formatAmount(amount: string, fuel: Fuel): string {
    return `${amountNumber.format(Number(amount))}${NBSP}${FUEL_UNIT[fuel]}`;
}

/** A cost in EUR, such as `65,20 €`. */
export function formatCost(cost: string): string {
    return euros.format(Number(cost));
}

/** A Unit price in EUR per unit of the Fuel, such as `1,610 €/l`. */
export function formatUnitPrice(price: string, fuel: Fuel): string {
    return `${unitPriceNumber.format(Number(price))}${NBSP}€/${FUEL_UNIT[fuel]}`;
}

/** A Consumption per 100 km in the Fuel's unit, such as `5,60 l/100 km`. */
export function formatConsumption(consumption: string, fuel: Fuel): string {
    return `${consumptionNumber.format(Number(consumption))}${NBSP}${FUEL_UNIT[fuel]}/100${NBSP}km`;
}

/** A stored decimal such as `40.500` as the User types it into the form: `40,5`. */
export function toTypedDecimal(value: string): string {
    return value
        .replace(/(\.\d*?)0+$/, '$1')
        .replace(/\.$/, '')
        .replace('.', ',');
}
