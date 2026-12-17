// Consumption: how much of one Fuel a Vehicle used per 100 km. Never stored, always calculated here from the Refuelings.
// Exact decimal maths on integers, as for the Unit price, so no floating point rounding creeps in.
import { isCalendarDate } from '../calendar-date';
import { divideHalfUp, fromScaled, toScaled } from '../decimal';
import type { Fuel } from '../generated/prisma/enums';
import { FUELS } from '../vehicles/fuel';

/** What a Refueling contributes to Consumption. Amounts are decimal strings with a dot, as stored. */
export type ConsumptionRefueling = {
    id: string;
    fuel: Fuel;
    amount: string;
    odometer: number;
    /** Wall-clock `YYYY-MM-DDTHH:mm:ss` (ADR-0001). */
    dateTime: string;
    fullTank: boolean;
    missed: boolean;
};

/** A measured stretch of one Fuel, from one Full tank Refueling to the next. */
export type Stretch = {
    fuel: Fuel;
    /** The Refueling that ends the stretch; the stretch belongs to its date. */
    endId: string;
    endDateTime: string;
    /** Total amount of the Refuelings after the first Full tank, up to and including the second, with 3 decimals. */
    amount: string;
    km: number;
    /** Per 100 km in the Fuel's unit, rounded half up to 2 decimals. */
    consumption: string;
};

/** The Consumption of one Fuel over a date range. */
export type RangeConsumption = {
    fuel: Fuel;
    /** Total amount over the stretches that end inside the range, with 3 decimals. */
    amount: string;
    /** Total km over the same stretches. */
    km: number;
    /** Per 100 km in the Fuel's unit, rounded half up to 2 decimals. */
    consumption: string;
};

/** Calendar dates `YYYY-MM-DD`, both days included. A null end has no limit, so `{ from: null, to: null }` is all time. */
export type DateRange = { from: string | null; to: string | null };

/** What a Refueling contributes to the Cost per 100 km: its total cost in EUR, as stored, when it was made and its reading. */
export type CostRefueling = { totalCost: string; dateTime: string; odometer: number };

/** A Refueling with all that the Consumption, Cost per 100 km and statistics calculations need. */
export type CalculationRefueling = ConsumptionRefueling & CostRefueling;

/** When a record was made and its Odometer reading. */
type OdometerReading = { dateTime: string; odometer: number };

/** An amount as a whole number of thousandths of the Fuel's unit. */
function toThousandths(amount: string): bigint {
    return toScaled(amount, 3, 'an amount');
}

/** A whole number of thousandths as a decimal string with 3 decimals. */
function fromThousandths(value: bigint): string {
    return fromScaled(value, 3);
}

/** Consumption per 100 km of `thousandths` of a unit over `km`: thousandths × 100 / km, in hundredths. */
function per100Km(thousandths: bigint, km: number): string {
    return fromScaled(divideHalfUp(thousandths * 10n, BigInt(km)), 2);
}

/** Every measured stretch, for each Fuel separately, oldest first. */
export function consumptionStretches(refuelings: readonly ConsumptionRefueling[]): Stretch[] {
    const ordered = [...refuelings].sort((a, b) => (a.dateTime < b.dateTime ? -1 : a.dateTime > b.dateTime ? 1 : 0));
    const stretches: Stretch[] = [];
    // The stretch of each Fuel that is still open: where it started, the amount added since, and whether a Missed
    // refueling has voided it.
    const openStretches = new Map<Fuel, { start: ConsumptionRefueling; amount: bigint; voided: boolean }>();
    for (const refueling of ordered) {
        const current = openStretches.get(refueling.fuel);
        const amount = (current?.amount ?? 0n) + toThousandths(refueling.amount);
        const voided = (current?.voided ?? false) || refueling.missed;
        const km = current ? refueling.odometer - current.start.odometer : 0;
        // A stretch without any distance has no Consumption to measure.
        if (current && refueling.fullTank && !voided && km > 0) {
            stretches.push({
                fuel: refueling.fuel,
                endId: refueling.id,
                endDateTime: refueling.dateTime,
                amount: fromThousandths(amount),
                km,
                consumption: per100Km(amount, km)
            });
        }
        if (refueling.fullTank) {
            openStretches.set(refueling.fuel, { start: refueling, amount: 0n, voided: false });
        } else if (current) {
            current.amount = amount;
            current.voided = voided;
        }
    }
    return stretches;
}

/** Whether a wall-clock date and time falls on a day of the range. Refuses a range that is not one. */
export function inDateRange(range: DateRange): (dateTime: string) => boolean {
    for (const end of [range.from, range.to]) {
        if (end !== null && !isCalendarDate(end)) {
            throw new Error(`Expected a date as YYYY-MM-DD, got "${end}"`);
        }
    }
    const { from, to } = range;
    if (from !== null && to !== null && from > to) {
        throw new Error(`Expected a range that starts on or before its end, got ${from} to ${to}`);
    }
    // `YYYY-MM-DD` strings sort as the days they name, and a date and time starts with its day.
    return (dateTime) => {
        const day = dateTime.slice(0, 10);
        return (from === null || day >= from) && (to === null || day <= to);
    };
}

/**
 * The Consumption of each Fuel over a date range: total amount ÷ total km over the stretches that end inside it, so a
 * stretch belongs to the date of the Refueling that ends it. Fuels without such a stretch are left out.
 */
export function rangeConsumption(stretches: readonly Stretch[], range: DateRange): RangeConsumption[] {
    const inRange = inDateRange(range);
    const totals = new Map<Fuel, { amount: bigint; km: number }>();
    for (const stretch of stretches) {
        if (inRange(stretch.endDateTime)) {
            const total = totals.get(stretch.fuel) ?? { amount: 0n, km: 0 };
            totals.set(stretch.fuel, { amount: total.amount + toThousandths(stretch.amount), km: total.km + stretch.km });
        }
    }
    return FUELS.flatMap((fuel) => {
        const total = totals.get(fuel);
        return total ? [{ fuel, amount: fromThousandths(total.amount), km: total.km, consumption: per100Km(total.amount, total.km) }] : [];
    });
}

/**
 * The Odometer readings the km driven in a date range run between: from the last reading before it, or the first one in
 * it when there is none before, to the last reading in it. Null when the range has no reading.
 */
function kmDrivenSpan(readings: readonly OdometerReading[], range: DateRange): { start: number; end: number } | null {
    const inRange = inDateRange(range);
    // Readings never go down in the history, so the last reading is the highest and the first the lowest.
    const inside = readings.filter(({ dateTime }) => inRange(dateTime)).map(({ odometer }) => odometer);
    if (inside.length === 0) {
        return null;
    }
    const { from } = range;
    const before = from === null ? [] : readings.filter(({ dateTime }) => dateTime.slice(0, 10) < from).map(({ odometer }) => odometer);
    return { start: before.length > 0 ? Math.max(...before) : Math.min(...inside), end: Math.max(...inside) };
}

/**
 * What a Vehicle cost to run per 100 km over a date range: the total cost of its Refuelings in the range, of every Fuel,
 * ÷ the km driven in the range (see `kmDrivenSpan`) × 100, in EUR rounded half up to 2 decimals. `refuelings` are all of
 * the Vehicle's Refuelings. A Refueling pays for the km driven since the one before it, so the km run between Refuelings'
 * readings only, never an Expense's: an Expense reading at either end of the range would count km whose fuel is paid
 * outside it, or leave out km paid inside it. A Refueling made at the reading the km start from is left out, as those km
 * are not counted. Null when no km were driven in the range.
 */
export function costPer100Km(refuelings: readonly CostRefueling[], range: DateRange): string | null {
    const inRange = inDateRange(range);
    const span = kmDrivenSpan(refuelings, range);
    const km = span ? span.end - span.start : 0;
    if (!span || km <= 0) {
        return null;
    }
    const cents = refuelings
        .filter(({ dateTime, odometer }) => inRange(dateTime) && odometer > span.start)
        .reduce((total, { totalCost }) => total + toScaled(totalCost, 2, 'a total cost'), 0n);
    // Cents × 100 / km is the cost per 100 km in cents.
    return fromScaled(divideHalfUp(cents * 100n, BigInt(km)), 2);
}
