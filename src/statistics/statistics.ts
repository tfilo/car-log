// Štatistiky: a Vehicle's figures over a date range, month by month. Never stored, always calculated here from its
// Refuelings and Expenses. Consumption, the Unit price and the Cost per 100 km reuse their own calculations, and every
// sum is exact decimal maths on integers, so no floating point rounding creeps in.
import { byName } from '../by-name';
import { fromScaled, toScaled } from '../decimal';
import type { Fuel } from '../generated/prisma/enums';
import {
    consumptionStretches,
    costPer100Km,
    inDateRange,
    rangeConsumption,
    type ConsumptionRefueling,
    type DateRange
} from '../refuelings/consumption';
import { unitPrice } from '../refuelings/unit-price';
import { FUELS } from '../vehicles/fuel';

/** What a Refueling contributes to the statistics. Amounts and costs are decimal strings with a dot, as stored. */
export type StatisticsRefueling = ConsumptionRefueling & { totalCost: string };

/** What an Expense contributes to the statistics. */
export type StatisticsExpense = {
    categoryId: string;
    categoryName: string;
    /** In EUR, with 2 decimals. */
    price: string;
    /** Wall-clock `YYYY-MM-DDTHH:mm:ss` (ADR-0001). */
    dateTime: string;
};

/** One calendar month of the range. Figures of a Fuel without any in the month are left out. */
export type MonthStatistics = {
    /** `YYYY-MM`. */
    month: string;
    /** Per Fuel, per 100 km in its unit with 2 decimals, over the stretches that end in the month and in the range. */
    consumption: Partial<Record<Fuel, string>>;
    /** Per Fuel, in EUR per unit with 3 decimals: the month's total cost ÷ total amount, so weighted by amount. */
    unitPrice: Partial<Record<Fuel, string>>;
    /** In EUR with 2 decimals. */
    refuelingCost: string;
    /** In EUR with 2 decimals. */
    expenseCost: string;
};

/** What the Expenses of one Category cost in the range. */
export type CategoryCost = { categoryId: string; name: string; /** In EUR with 2 decimals. */ cost: string };

/** A Vehicle's statistics over a date range. */
export type Statistics = {
    /** Whether the range has no Refueling and no Expense. */
    empty: boolean;
    totals: {
        /** In EUR with 2 decimals, as are the other totals. */
        refuelings: string;
        expenses: string;
        total: string;
        /** Null when no km were driven in the range. */
        costPer100Km: string | null;
    };
    /** Every month of the range, oldest first; for all time, from the month of the first record to that of the last. */
    months: MonthStatistics[];
    /** Every Category with Expenses in the range, by name. */
    expensesByCategory: CategoryCost[];
};

/** Every month `YYYY-MM` from the month of `from` to that of `to`, calendar dates `YYYY-MM-DD`. */
export function monthsOf(from: string, to: string): string[] {
    const months: string[] = [];
    let year = Number(from.slice(0, 4));
    let month = Number(from.slice(5, 7));
    const last = to.slice(0, 7);
    for (;;) {
        const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
        if (key > last) {
            return months;
        }
        months.push(key);
        year += Math.floor(month / 12);
        month = (month % 12) + 1;
    }
}

const cents = (cost: string) => toScaled(cost, 2, 'a cost');
const thousandths = (amount: string) => toScaled(amount, 3, 'an amount');
const toCost = (value: bigint) => fromScaled(value, 2);
const monthOf = (dateTime: string) => dateTime.slice(0, 7);

/** Sums up `value` of every item. */
function sum<T>(items: readonly T[], value: (item: T) => bigint): bigint {
    return items.reduce((total, item) => total + value(item), 0n);
}

/** Sums up `value` of each item by `key`. */
function sumBy<T>(items: readonly T[], key: (item: T) => string, value: (item: T) => bigint): Map<string, bigint> {
    const sums = new Map<string, bigint>();
    for (const item of items) {
        sums.set(key(item), (sums.get(key(item)) ?? 0n) + value(item));
    }
    return sums;
}

/** The weighted Unit price of each Fuel bought in one month. */
function monthUnitPrices(refuelings: readonly StatisticsRefueling[]): Partial<Record<Fuel, string>> {
    const prices: Partial<Record<Fuel, string>> = {};
    for (const fuel of FUELS) {
        const ofFuel = refuelings.filter((refueling) => refueling.fuel === fuel);
        if (ofFuel.length > 0) {
            const cost = sum(ofFuel, ({ totalCost }) => cents(totalCost));
            const amount = sum(ofFuel, ({ amount }) => thousandths(amount));
            const price = unitPrice(toCost(cost), fromScaled(amount, 3));
            if (price !== null) {
                prices[fuel] = price;
            }
        }
    }
    return prices;
}

/**
 * A Vehicle's statistics over a date range. `refuelings` and `expenses` are all of the Vehicle's records: a stretch,
 * and the km of the Cost per 100 km, can start before the range.
 */
export function calculateStatistics(
    refuelings: readonly StatisticsRefueling[],
    expenses: readonly StatisticsExpense[],
    range: DateRange
): Statistics {
    const inRange = inDateRange(range);
    const rangeRefuelings = refuelings.filter(({ dateTime }) => inRange(dateTime));
    const rangeExpenses = expenses.filter(({ dateTime }) => inRange(dateTime));
    const refuelingTotal = sum(rangeRefuelings, ({ totalCost }) => cents(totalCost));
    const expenseTotal = sum(rangeExpenses, ({ price }) => cents(price));

    const days = [...rangeRefuelings, ...rangeExpenses].map(({ dateTime }) => dateTime.slice(0, 10)).sort();
    const first = range.from ?? days.at(0);
    const last = range.to ?? days.at(-1);
    const stretches = consumptionStretches(refuelings);
    const refuelingCosts = sumBy(
        rangeRefuelings,
        ({ dateTime }) => monthOf(dateTime),
        ({ totalCost }) => cents(totalCost)
    );
    const expenseCosts = sumBy(
        rangeExpenses,
        ({ dateTime }) => monthOf(dateTime),
        ({ price }) => cents(price)
    );
    const months = (first === undefined || last === undefined ? [] : monthsOf(first, last)).map((month) => ({
        month,
        // A stretch belongs to the month of the Refueling that ends it.
        consumption: Object.fromEntries(
            rangeConsumption(
                stretches.filter(({ endDateTime }) => monthOf(endDateTime) === month),
                range
            ).map(({ fuel, consumption }) => [fuel, consumption])
        ),
        unitPrice: monthUnitPrices(rangeRefuelings.filter(({ dateTime }) => monthOf(dateTime) === month)),
        refuelingCost: toCost(refuelingCosts.get(month) ?? 0n),
        expenseCost: toCost(expenseCosts.get(month) ?? 0n)
    }));

    const categoryCosts = sumBy(
        rangeExpenses,
        ({ categoryId }) => categoryId,
        ({ price }) => cents(price)
    );
    const names = new Map(rangeExpenses.map(({ categoryId, categoryName }) => [categoryId, categoryName]));
    const expensesByCategory = [...categoryCosts]
        .map(([categoryId, cost]) => ({ categoryId, name: names.get(categoryId) ?? '', cost: toCost(cost) }))
        .sort((a, b) => byName.compare(a.name, b.name));

    return {
        empty: rangeRefuelings.length === 0 && rangeExpenses.length === 0,
        totals: {
            refuelings: toCost(refuelingTotal),
            expenses: toCost(expenseTotal),
            total: toCost(refuelingTotal + expenseTotal),
            costPer100Km: costPer100Km(refuelings, range)
        },
        months,
        expensesByCategory
    };
}
