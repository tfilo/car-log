import { describe, expect, it } from 'vitest';
import { Fuel } from '../generated/prisma/enums';
import type { CalculationRefueling } from '../refuelings/consumption';
import { calculateStatistics, monthsOf, type StatisticsExpense } from './statistics';

/** A full tank of petrol for 60 EUR, with any of its values changed. */
function refueling(id: string, change: Partial<CalculationRefueling>): CalculationRefueling {
    return {
        id,
        fuel: Fuel.PETROL,
        amount: '40.000',
        totalCost: '60.00',
        odometer: 0,
        dateTime: '2026-03-01T08:00:00',
        fullTank: true,
        missed: false,
        ...change
    };
}

function expense(categoryId: string, categoryName: string, price: string, dateTime: string): StatisticsExpense {
    return { categoryId, categoryName, price, dateTime };
}

describe('monthsOf', () => {
    it('lists every month from the first day to the last, across a new year', () => {
        expect(monthsOf('2025-11-13', '2026-02-01')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    });

    it('lists one month for days of the same month', () => {
        expect(monthsOf('2026-03-05', '2026-03-05')).toEqual(['2026-03']);
    });
});

describe('calculateStatistics', () => {
    it('adds up the Refueling and Expense costs inside the range only, and their total', () => {
        const { totals } = calculateStatistics(
            [
                refueling('a', { totalCost: '50.10', odometer: 1000, dateTime: '2026-02-28T23:59:59' }),
                refueling('b', { totalCost: '60.25', odometer: 1500, dateTime: '2026-03-01T00:00:00' }),
                refueling('c', { totalCost: '70.30', odometer: 2000, dateTime: '2026-03-31T23:59:59' }),
                refueling('d', { totalCost: '80.00', odometer: 2500, dateTime: '2026-04-01T00:00:00' })
            ],
            [
                expense('x', 'Servis', '100.05', '2026-02-28T10:00:00'),
                expense('x', 'Servis', '120.10', '2026-03-15T10:00:00'),
                expense('y', 'STK', '30.00', '2026-03-31T10:00:00')
            ],
            { from: '2026-03-01', to: '2026-03-31' }
        );

        // 1 000 km from the reading before the range (1 000) to the last one in it (2 000) cost 130.55 EUR.
        expect(totals).toEqual({ refuelings: '130.55', expenses: '150.10', total: '280.65', costPer100Km: '13.06' });
    });

    it('has zero totals and no Cost per 100 km for a range without records', () => {
        const statistics = calculateStatistics([refueling('a', {})], [], { from: '2027-01-01', to: '2027-01-31' });

        expect(statistics.totals).toEqual({ refuelings: '0.00', expenses: '0.00', total: '0.00', costPer100Km: null });
        expect(statistics.empty).toBe(true);
    });

    it('lists every month of the range, with the Refueling and Expense costs of each', () => {
        const { months } = calculateStatistics(
            [refueling('a', { totalCost: '50.00', dateTime: '2026-01-10T08:00:00' })],
            [expense('x', 'Servis', '20.00', '2026-01-31T23:59:59'), expense('x', 'Servis', '35.50', '2026-03-01T00:00:00')],
            { from: '2025-12-15', to: '2026-03-14' }
        );

        expect(months.map(({ month, refuelingCost, expenseCost }) => ({ month, refuelingCost, expenseCost }))).toEqual([
            { month: '2025-12', refuelingCost: '0.00', expenseCost: '0.00' },
            { month: '2026-01', refuelingCost: '50.00', expenseCost: '20.00' },
            { month: '2026-02', refuelingCost: '0.00', expenseCost: '0.00' },
            { month: '2026-03', refuelingCost: '0.00', expenseCost: '35.50' }
        ]);
    });

    it('lists all time from the month of the first record to that of the last, and nothing without records', () => {
        const { months } = calculateStatistics(
            [refueling('a', { dateTime: '2026-03-10T08:00:00' })],
            [expense('x', 'Servis', '20.00', '2026-01-20T08:00:00')],
            { from: null, to: null }
        );

        expect(months.map(({ month }) => month)).toEqual(['2026-01', '2026-02', '2026-03']);
        expect(calculateStatistics([], [], { from: null, to: null }).months).toEqual([]);
    });

    it('gives each month the Consumption of each Fuel over the stretches that end in it, the stretch belonging to its ending Refueling', () => {
        const { months } = calculateStatistics(
            [
                refueling('a', { odometer: 10_000, dateTime: '2026-01-25T08:00:00' }),
                // Ends in February a stretch that started in January: 50 l over 1 000 km.
                refueling('b', { odometer: 11_000, amount: '50.000', dateTime: '2026-02-05T08:00:00' }),
                // Two stretches end in March: (30 + 36) l over (500 + 600) km is 6 l/100 km, not the average of 6 and 6.
                refueling('c', { odometer: 11_500, amount: '30.000', dateTime: '2026-03-01T08:00:00' }),
                refueling('d', { odometer: 12_100, amount: '36.000', dateTime: '2026-03-20T08:00:00' }),
                refueling('e', { fuel: Fuel.LPG, odometer: 11_000, amount: '20.000', dateTime: '2026-02-05T09:00:00' }),
                refueling('f', { fuel: Fuel.LPG, odometer: 12_100, amount: '88.000', dateTime: '2026-03-20T09:00:00' })
            ],
            [],
            { from: '2026-02-01', to: '2026-03-31' }
        );

        expect(months.map(({ month, consumption }) => ({ month, consumption }))).toEqual([
            { month: '2026-02', consumption: { [Fuel.PETROL]: '5.00' } },
            { month: '2026-03', consumption: { [Fuel.PETROL]: '6.00', [Fuel.LPG]: '8.00' } }
        ]);
    });

    it('leaves out a stretch that ends after the range, even in the same month', () => {
        const { months } = calculateStatistics(
            [
                refueling('a', { odometer: 10_000, dateTime: '2026-03-01T08:00:00' }),
                refueling('b', { odometer: 10_500, dateTime: '2026-03-20T08:00:00' })
            ],
            [],
            { from: '2026-03-01', to: '2026-03-15' }
        );

        expect(months).toEqual([expect.objectContaining({ month: '2026-03', consumption: {} })]);
    });

    it('averages the Unit price of each Fuel in a month weighted by amount: total cost ÷ total amount', () => {
        const { months } = calculateStatistics(
            [
                // 10 l at 2.000 and 30 l at 1.500: 65 EUR for 40 l is 1.625, not the plain average 1.750.
                refueling('a', { amount: '10.000', totalCost: '20.00', dateTime: '2026-03-01T08:00:00' }),
                refueling('b', { amount: '30.000', totalCost: '45.00', dateTime: '2026-03-15T08:00:00', fullTank: false }),
                refueling('c', { fuel: Fuel.ELECTRICITY, amount: '30.500', totalCost: '12.20', dateTime: '2026-03-10T08:00:00' }),
                refueling('d', { amount: '20.000', totalCost: '33.00', dateTime: '2026-04-01T08:00:00' })
            ],
            [],
            { from: '2026-03-01', to: '2026-04-30' }
        );

        expect(months.map(({ month, unitPrice }) => ({ month, unitPrice }))).toEqual([
            { month: '2026-03', unitPrice: { [Fuel.PETROL]: '1.625', [Fuel.ELECTRICITY]: '0.400' } },
            { month: '2026-04', unitPrice: { [Fuel.PETROL]: '1.650' } }
        ]);
    });

    it('adds up the Expenses of each Category inside the range, by name', () => {
        const { expensesByCategory } = calculateStatistics(
            [],
            [
                expense('y', 'STK', '30.00', '2026-03-31T10:00:00'),
                expense('x', 'Servis', '100.05', '2026-03-01T10:00:00'),
                expense('x', 'Servis', '20.00', '2026-03-15T10:00:00'),
                expense('z', 'Diaľničná známka', '50.00', '2026-04-01T10:00:00')
            ],
            { from: '2026-03-01', to: '2026-03-31' }
        );

        expect(expensesByCategory).toEqual([
            { categoryId: 'x', name: 'Servis', cost: '120.05' },
            { categoryId: 'y', name: 'STK', cost: '30.00' }
        ]);
    });
});
