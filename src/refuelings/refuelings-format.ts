// How the Tankovanie page shows what only Refuelings have: amounts, Unit prices and Consumption in the Fuel's unit,
// the sk-SK way. Dates, Odometer readings and costs are formatted in ../format.ts.
import { NBSP } from '../format';
import type { Fuel } from '../generated/prisma/enums';
import { FUEL_UNIT } from '../vehicles/fuel';

const amountNumber = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 3 });
const unitPriceNumber = new Intl.NumberFormat('sk-SK', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const consumptionNumber = new Intl.NumberFormat('sk-SK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** An amount in the Fuel's unit, such as `40,5 l`. */
export function formatAmount(amount: string, fuel: Fuel): string {
    return `${amountNumber.format(Number(amount))}${NBSP}${FUEL_UNIT[fuel]}`;
}

/** A Unit price in EUR per unit of the Fuel, such as `1,610 €/l`. */
export function formatUnitPrice(price: string, fuel: Fuel): string {
    return `${unitPriceNumber.format(Number(price))}${NBSP}€/${FUEL_UNIT[fuel]}`;
}

/** A Consumption per 100 km in the Fuel's unit, such as `5,60 l/100 km`. */
export function formatConsumption(consumption: string, fuel: Fuel): string {
    return `${consumptionNumber.format(Number(consumption))}${NBSP}${FUEL_UNIT[fuel]}/100${NBSP}km`;
}
