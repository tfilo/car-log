import { describe, expect, it } from 'vitest';
import { Fuel } from '../generated/prisma/enums';
import {
    consumptionStretches,
    costPer100Km,
    inDateRange,
    rangeConsumption,
    type ConsumptionRefueling,
    type DateRange
} from './consumption';

/** A full tank of petrol, with any of its values changed. */
function refueling(id: string, change: Partial<ConsumptionRefueling>): ConsumptionRefueling {
    return {
        id,
        fuel: Fuel.PETROL,
        amount: '40.000',
        odometer: 0,
        dateTime: '2026-03-01T08:00:00',
        fullTank: true,
        missed: false,
        ...change
    };
}

describe('consumptionStretches', () => {
    it('measures a stretch from one Full tank to the next, adding up the partial fills inside it', () => {
        const stretches = consumptionStretches([
            refueling('a', { odometer: 10_000, dateTime: '2026-03-01T08:00:00', amount: '45.000' }),
            refueling('b', { odometer: 10_300, dateTime: '2026-03-05T08:00:00', amount: '15.500', fullTank: false }),
            refueling('c', { odometer: 10_800, dateTime: '2026-03-10T08:00:00', amount: '24.500' })
        ]);

        // (15.5 + 24.5) / 800 km × 100 = 5 l/100 km; the first Full tank's own amount is not counted.
        expect(stretches).toEqual([
            { fuel: Fuel.PETROL, endId: 'c', endDateTime: '2026-03-10T08:00:00', amount: '40.000', km: 800, consumption: '5.00' }
        ]);
    });

    it.each([
        ['the Refueling that ends it', 'c'],
        ['a Refueling inside it', 'b']
    ])('voids a stretch with a Missed refueling on %s, and measures the next one', (_, missedId) => {
        const stretches = consumptionStretches([
            refueling('a', { odometer: 10_000, dateTime: '2026-03-01T08:00:00' }),
            refueling('b', { odometer: 10_300, dateTime: '2026-03-05T08:00:00', fullTank: false, missed: missedId === 'b' }),
            refueling('c', { odometer: 10_800, dateTime: '2026-03-10T08:00:00', missed: missedId === 'c' }),
            refueling('d', { odometer: 11_400, dateTime: '2026-03-20T08:00:00', amount: '36.000' })
        ]);

        expect(stretches.map(({ endId, consumption }) => ({ endId, consumption }))).toEqual([{ endId: 'd', consumption: '6.00' }]);
    });

    it('does not void the stretch that starts at a Missed refueling', () => {
        const stretches = consumptionStretches([
            refueling('a', { odometer: 10_000, dateTime: '2026-03-01T08:00:00', missed: true }),
            refueling('b', { odometer: 10_500, dateTime: '2026-03-10T08:00:00', amount: '30.000' })
        ]);

        expect(stretches.map(({ endId, consumption }) => ({ endId, consumption }))).toEqual([{ endId: 'b', consumption: '6.00' }]);
    });

    it('measures each Fuel separately, so Refuelings of another Fuel do not end or fill a stretch', () => {
        const stretches = consumptionStretches([
            refueling('p1', { odometer: 10_000, dateTime: '2026-03-01T08:00:00' }),
            refueling('l1', { fuel: Fuel.LPG, odometer: 10_100, dateTime: '2026-03-02T08:00:00' }),
            refueling('l2', { fuel: Fuel.LPG, odometer: 10_300, dateTime: '2026-03-04T08:00:00', amount: '20.000', fullTank: false }),
            refueling('l3', { fuel: Fuel.LPG, odometer: 10_600, dateTime: '2026-03-08T08:00:00', amount: '29.000' }),
            refueling('p2', { odometer: 11_000, dateTime: '2026-03-10T08:00:00', amount: '7.000' })
        ]);

        expect(stretches.map(({ fuel, endId, km, consumption }) => ({ fuel, endId, km, consumption }))).toEqual([
            { fuel: Fuel.LPG, endId: 'l3', km: 500, consumption: '9.80' },
            { fuel: Fuel.PETROL, endId: 'p2', km: 1000, consumption: '0.70' }
        ]);
    });

    it('ignores Refuelings before the first Full tank, and a stretch without any distance', () => {
        const stretches = consumptionStretches([
            refueling('a', { odometer: 9_800, dateTime: '2026-02-20T08:00:00', fullTank: false }),
            refueling('b', { odometer: 10_000, dateTime: '2026-03-01T08:00:00' }),
            refueling('c', { odometer: 10_000, dateTime: '2026-03-01T08:10:00', amount: '1.000' }),
            refueling('d', { odometer: 10_300, dateTime: '2026-03-05T08:00:00', amount: '20.000' })
        ]);

        expect(stretches.map(({ endId, consumption }) => ({ endId, consumption }))).toEqual([{ endId: 'd', consumption: '6.67' }]);
    });

    it('rounds half up to 2 decimals', () => {
        // 0.005 l over 100 km is exactly 0.005 l/100 km.
        const stretches = consumptionStretches([
            refueling('a', { odometer: 0 }),
            refueling('b', { odometer: 100, dateTime: '2026-03-02T08:00:00', amount: '0.005' })
        ]);

        expect(stretches[0].consumption).toBe('0.01');
    });

    it.each([
        ['4 decimals', '1.2345'],
        ['a comma', '1,5'],
        ['a negative amount', '-1'],
        ['an empty amount', '']
    ])('refuses an amount with %s', (_, amount) => {
        expect(() => consumptionStretches([refueling('a', { amount })])).toThrow(/^Expected an amount with up to 3 decimals, got/);
    });
});

/** The ranges that are not one: impossible dates, malformed dates and a range that ends before it starts. */
const INVALID_RANGES: [string, DateRange][] = [
    ['February 30', { from: '2026-02-30', to: null }],
    ['February 29 outside a leap year', { from: '2026-02-29', to: null }],
    ['month 13', { from: null, to: '2026-13-01' }],
    ['day 0', { from: '2026-03-00', to: null }],
    ['a year after 2100', { from: null, to: '2101-01-01' }],
    ['a date and time', { from: '2026-03-01T00:00:00', to: null }],
    ['a date and time without seconds', { from: null, to: '2026-01-05T00:00' }],
    ['a date without its day', { from: '2026-03', to: null }],
    ['a month and day without leading zeros', { from: '2026-1-5', to: null }],
    ['a date in another format', { from: null, to: '01.03.2026' }],
    ['a date with spaces around it', { from: ' 2026-03-01', to: null }],
    ['an empty date', { from: '', to: null }],
    ['a range that ends before it starts', { from: '2026-03-02', to: '2026-03-01' }]
];

describe('inDateRange', () => {
    it('includes both edge days, from their first to their last second', () => {
        const inRange = inDateRange({ from: '2026-03-01', to: '2026-03-31' });

        expect(inRange('2026-02-28T23:59:59')).toBe(false);
        expect(inRange('2026-03-01T00:00:00')).toBe(true);
        expect(inRange('2026-03-31T23:59:59')).toBe(true);
        expect(inRange('2026-04-01T00:00:00')).toBe(false);
    });

    it('takes a range of one day, and an open end as no limit', () => {
        expect(inDateRange({ from: '2026-03-01', to: '2026-03-01' })('2026-03-01T12:00:00')).toBe(true);
        expect(inDateRange({ from: '2026-03-01', to: null })('2100-12-31T23:59:59')).toBe(true);
        expect(inDateRange({ from: null, to: '2026-03-01' })('1900-01-01T00:00:00')).toBe(true);
        expect(inDateRange({ from: null, to: null })('2026-03-01T12:00:00')).toBe(true);
    });

    it.each(INVALID_RANGES)('refuses %s', (_, range) => {
        expect(() => inDateRange(range)).toThrow(/^Expected a (date as YYYY-MM-DD|range that starts on or before its end), got/);
    });
});

describe('rangeConsumption', () => {
    // Full tanks of petrol on 25 Feb, 10 Mar, 31 Mar and 5 Apr: stretches end on 10 Mar, 31 Mar and 5 Apr.
    const stretches = consumptionStretches([
        refueling('feb25', { odometer: 10_000, dateTime: '2026-02-25T08:00:00' }),
        refueling('mar10', { odometer: 10_100, dateTime: '2026-03-10T08:00:00', amount: '10.000' }),
        refueling('mar31', { odometer: 11_000, dateTime: '2026-03-31T23:59:59', amount: '45.000' }),
        refueling('apr05', { odometer: 11_500, dateTime: '2026-04-05T08:00:00', amount: '30.000' })
    ]);

    it('counts every stretch that ends inside the range, even one that started before it, as total amount ÷ total km', () => {
        // (10 + 45) / (100 + 900) × 100 = 5.5, not the average of 10 and 5.
        expect(rangeConsumption(stretches, { from: '2026-03-01', to: '2026-03-31' })).toEqual([
            { fuel: Fuel.PETROL, amount: '55.000', km: 1000, consumption: '5.50' }
        ]);
    });

    it('leaves out a stretch that ends after the range, and includes both edge days', () => {
        expect(rangeConsumption(stretches, { from: '2026-03-31', to: '2026-04-04' })).toEqual([
            { fuel: Fuel.PETROL, amount: '45.000', km: 900, consumption: '5.00' }
        ]);
    });

    it('takes an open end as no limit', () => {
        expect(rangeConsumption(stretches, { from: '2026-03-11', to: null })).toEqual([
            { fuel: Fuel.PETROL, amount: '75.000', km: 1400, consumption: '5.36' }
        ]);
        expect(rangeConsumption(stretches, { from: null, to: null })).toEqual([
            { fuel: Fuel.PETROL, amount: '85.000', km: 1500, consumption: '5.67' }
        ]);
    });

    it('gives each Fuel its own figure, in the order of the fixed list, and none for a Fuel without a stretch in the range', () => {
        const mixed = consumptionStretches([
            refueling('p1', { odometer: 0, dateTime: '2026-03-01T08:00:00' }),
            refueling('l1', { fuel: Fuel.LPG, odometer: 100, dateTime: '2026-03-02T08:00:00' }),
            refueling('l2', { fuel: Fuel.LPG, odometer: 600, dateTime: '2026-03-08T08:00:00', amount: '50.000' }),
            refueling('p2', { odometer: 1000, dateTime: '2026-04-10T08:00:00', amount: '20.000' })
        ]);

        expect(rangeConsumption(mixed, { from: null, to: null })).toEqual([
            { fuel: Fuel.PETROL, amount: '20.000', km: 1000, consumption: '2.00' },
            { fuel: Fuel.LPG, amount: '50.000', km: 500, consumption: '10.00' }
        ]);
        expect(rangeConsumption(mixed, { from: '2026-03-01', to: '2026-03-31' })).toEqual([
            { fuel: Fuel.LPG, amount: '50.000', km: 500, consumption: '10.00' }
        ]);
    });

    it.each(INVALID_RANGES)('refuses %s', (_, range) => {
        expect(() => rangeConsumption(stretches, range)).toThrow(
            /^Expected a (date as YYYY-MM-DD|range that starts on or before its end), got/
        );
    });
});

describe('costPer100Km', () => {
    const refuelings = [
        { totalCost: '50.00', dateTime: '2026-02-25T08:00:00', odometer: 10_000 },
        { totalCost: '60.00', dateTime: '2026-03-10T08:00:00', odometer: 10_600 },
        { totalCost: '15.50', dateTime: '2026-03-20T08:00:00', odometer: 11_000 },
        { totalCost: '70.00', dateTime: '2026-04-05T08:00:00', odometer: 11_500 }
    ];
    // Readings of every record in the odometer history, whatever its Fuel.
    const readings = [
        { dateTime: '2026-02-25T08:00:00', odometer: 10_000 },
        { dateTime: '2026-03-10T08:00:00', odometer: 10_600 },
        { dateTime: '2026-03-20T08:00:00', odometer: 11_000 },
        { dateTime: '2026-04-05T08:00:00', odometer: 11_500 }
    ];

    it("divides the cost of every Refueling in the range, of all Fuels, by the km from the last reading before it to the range's last reading", () => {
        // (60 + 15.50) / (11 000 − 10 000) × 100
        expect(costPer100Km(refuelings, readings, { from: '2026-03-01', to: '2026-03-31' })).toBe('7.55');
    });

    it('measures from the first reading in the range when there is none before it, leaving out the cost of a Refueling at that reading', () => {
        // The 50 on 25 February paid for km driven before 10 000, which are not counted: (60 + 15.50 + 70) / (11 500 − 10 000) × 100
        expect(costPer100Km(refuelings, readings, { from: null, to: null })).toBe('9.70');
        // 60 / (10 600 − 10 000) × 100
        expect(costPer100Km(refuelings, readings, { from: '2026-01-01', to: '2026-03-15' })).toBe('10.00');
    });

    it('leaves out a Refueling in the range at the reading before it, as no km were driven since', () => {
        // An Expense records 10 000 on 28 February; a top-up on 1 March at the same reading paid for km before it.
        const withExpense = [{ dateTime: '2026-02-28T08:00:00', odometer: 10_000 }, ...readings];
        const withTopUp = [...refuelings, { totalCost: '5.00', dateTime: '2026-03-01T08:00:00', odometer: 10_000 }];

        // (60 + 15.50) / (11 000 − 10 000) × 100, without the 5
        expect(costPer100Km(withTopUp, withExpense, { from: '2026-03-01', to: '2026-03-31' })).toBe('7.55');
    });

    it('has no Cost per 100 km without any distance in the range', () => {
        expect(costPer100Km(refuelings, readings, { from: '2026-02-25', to: '2026-02-28' })).toBeNull();
        expect(costPer100Km(refuelings, readings, { from: '2026-05-01', to: '2026-05-31' })).toBeNull();
        expect(costPer100Km([], [], { from: null, to: null })).toBeNull();
    });

    it.each(INVALID_RANGES)('refuses %s', (_, range) => {
        expect(() => costPer100Km(refuelings, readings, range)).toThrow(
            /^Expected a (date as YYYY-MM-DD|range that starts on or before its end), got/
        );
    });

    it.each([
        ['3 decimals', '15.505'],
        ['a comma', '15,50'],
        ['a negative cost', '-15.50'],
        ['an empty cost', '']
    ])('refuses a total cost with %s', (_, totalCost) => {
        expect(() =>
            costPer100Km([{ totalCost, dateTime: '2026-03-10T08:00:00', odometer: 10_600 }], readings, { from: null, to: null })
        ).toThrow(/^Expected a total cost with up to 2 decimals, got/);
    });
});
