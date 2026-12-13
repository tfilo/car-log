// How the Tankovanie page shows Refuelings: numbers the sk-SK way, and dates and times read straight from the
// wall-clock string, never through a `Date` (ADR-0001).

const WALL_CLOCK = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):\d{2}$/;

/** A wall-clock date and time `YYYY-MM-DDTHH:mm:ss` as `1.3.2026 14:05`. */
export function formatDateTime(value: string): string {
    const match = WALL_CLOCK.exec(value);
    if (!match) {
        throw new Error(`Expected a date and time as YYYY-MM-DDTHH:mm:ss, got "${value}"`);
    }
    const [, year, month, day, hours, minutes] = match;
    return `${Number(day)}.${Number(month)}.${year} ${hours}:${minutes}`;
}

const NBSP = ' ';

const wholeNumber = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 });
const amountNumber = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 3 });
const unitPriceNumber = new Intl.NumberFormat('sk-SK', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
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
export function formatAmount(amount: string, unit: string): string {
    return `${amountNumber.format(Number(amount))}${NBSP}${unit}`;
}

/** A cost in EUR, such as `65,20 €`. */
export function formatCost(cost: string): string {
    return euros.format(Number(cost));
}

/** A Unit price, such as `1,610 €/l`. */
export function formatUnitPrice(price: string, unit: string): string {
    return `${unitPriceNumber.format(Number(price))}${NBSP}€/${unit}`;
}

/** A stored decimal such as `40.500` as the User types it into the form: `40,5`. */
export function toTypedDecimal(value: string): string {
    return value
        .replace(/(\.\d*?)0+$/, '$1')
        .replace(/\.$/, '')
        .replace('.', ',');
}
