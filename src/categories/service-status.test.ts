import { describe, expect, it } from 'vitest';
import { ServiceStatus, serviceRemaining, serviceStatus } from './service-status';

const NOW = '2026-12-14T12:00:00';

describe('serviceStatus', () => {
    it('gives no status to a Category without a Service interval', () => {
        expect(
            serviceStatus(
                { km: null, months: null },
                { latestDateTime: '2026-01-01T00:00:00', latestReading: null, currentOdometer: null, firstRegistration: null },
                NOW
            )
        ).toBeNull();
    });

    it('is Never recorded when nothing is measured: no reading of the Vehicle, and no Expense or First registration', () => {
        const nothing = { latestDateTime: null, latestReading: null, currentOdometer: null, firstRegistration: null };
        expect(serviceStatus({ km: 15_000, months: null }, nothing, NOW)).toBe(ServiceStatus.NEVER_RECORDED);
        expect(serviceStatus({ km: null, months: 12 }, nothing, NOW)).toBe(ServiceStatus.NEVER_RECORDED);
        expect(serviceStatus({ km: 15_000, months: 12 }, nothing, NOW)).toBe(ServiceStatus.NEVER_RECORDED);
        const withReading = { ...nothing, currentOdometer: 50_000 };
        expect(serviceStatus({ km: null, months: 12 }, withReading, NOW)).toBe(ServiceStatus.NEVER_RECORDED);
    });

    describe('without Expenses in the Category', () => {
        const noExpenses = { latestDateTime: null, latestReading: null, currentOdometer: null, firstRegistration: null };

        it.each([
            [0, ServiceStatus.OK],
            [13_999, ServiceStatus.OK],
            [14_000, ServiceStatus.DUE_SOON],
            [15_000, ServiceStatus.OVERDUE]
        ])('counts the distance part from 0 km: at %i km every 15 000 km is %s', (currentOdometer, status) => {
            expect(serviceStatus({ km: 15_000, months: null }, { ...noExpenses, currentOdometer }, NOW)).toBe(status);
        });

        it.each([
            ['2026-06-01', ServiceStatus.OK],
            ['2025-12-14', ServiceStatus.OVERDUE],
            ['2025-12-15', ServiceStatus.DUE_SOON],
            ['2026-01-13', ServiceStatus.DUE_SOON],
            ['2026-01-14', ServiceStatus.OK]
        ])(
            'counts the time part from the start of the First registration day: from %s every 12 months is %s',
            (firstRegistration, status) => {
                expect(serviceStatus({ km: null, months: 12 }, { ...noExpenses, firstRegistration }, NOW)).toBe(status);
            }
        );

        it('measures the part it can when the other has nothing to count from', () => {
            expect(serviceStatus({ km: 15_000, months: 12 }, { ...noExpenses, currentOdometer: 15_000 }, NOW)).toBe(ServiceStatus.OVERDUE);
            expect(serviceStatus({ km: 15_000, months: 12 }, { ...noExpenses, firstRegistration: '2025-12-01' }, NOW)).toBe(
                ServiceStatus.OVERDUE
            );
        });
    });

    describe('distance part, from the latest Expense with a reading at 40 000 km, every 15 000 km (due at 55 000 km)', () => {
        const atOdometer = (currentOdometer: number) =>
            serviceStatus(
                { km: 15_000, months: null },
                { latestDateTime: '2026-01-01T08:00:00', latestReading: 40_000, currentOdometer, firstRegistration: null },
                NOW
            );

        it.each([
            [40_000, ServiceStatus.OK],
            [53_999, ServiceStatus.OK],
            [54_000, ServiceStatus.DUE_SOON],
            [54_999, ServiceStatus.DUE_SOON],
            [55_000, ServiceStatus.OVERDUE],
            [70_000, ServiceStatus.OVERDUE]
        ])('at %i km is %s', (currentOdometer, status) => {
            expect(atOdometer(currentOdometer)).toBe(status);
        });

        it('counts from 0 km when no Expense of the Category has a reading yet', () => {
            expect(
                serviceStatus(
                    { km: 15_000, months: null },
                    { latestDateTime: '2020-01-01T08:00:00', latestReading: null, currentOdometer: 90_000, firstRegistration: null },
                    NOW
                )
            ).toBe(ServiceStatus.OVERDUE);
        });
    });

    describe('time part, from the latest Expense at 15.3.2026 10:00, every 12 months (due at 15.3.2027 10:00)', () => {
        const at = (now: string) =>
            serviceStatus(
                { km: null, months: 12 },
                { latestDateTime: '2026-03-15T10:00:00', latestReading: null, currentOdometer: null, firstRegistration: null },
                now
            );

        it.each([
            ['2026-03-15T10:00:00', ServiceStatus.OK],
            ['2027-02-13T09:59:59', ServiceStatus.OK],
            ['2027-02-13T10:00:00', ServiceStatus.DUE_SOON],
            ['2027-03-15T09:59:59', ServiceStatus.DUE_SOON],
            ['2027-03-15T10:00:00', ServiceStatus.OVERDUE],
            ['2028-01-01T00:00:00', ServiceStatus.OVERDUE]
        ])('at %s is %s', (now, status) => {
            expect(at(now)).toBe(status);
        });

        it('counts 30 days back across the turn of a year', () => {
            const from20January = (now: string) =>
                serviceStatus(
                    { km: null, months: 12 },
                    { latestDateTime: '2026-01-20T10:00:00', latestReading: null, currentOdometer: null, firstRegistration: null },
                    now
                );
            expect(from20January('2026-12-21T09:59:59')).toBe(ServiceStatus.OK);
            expect(from20January('2026-12-21T10:00:00')).toBe(ServiceStatus.DUE_SOON);
        });

        it.each([
            ['2026-01-31T08:00:00', 1, '2026-02-28T07:59:59', '2026-02-28T08:00:00'],
            ['2024-01-31T08:00:00', 1, '2024-02-29T07:59:59', '2024-02-29T08:00:00'],
            ['2026-08-31T08:00:00', 6, '2027-02-28T07:59:59', '2027-02-28T08:00:00'],
            ['2026-11-30T08:00:00', 3, '2027-02-28T07:59:59', '2027-02-28T08:00:00']
        ])('from %s, %i months run out on the last day of a shorter month', (latestDateTime, months, justBefore, dueAt) => {
            const status = (now: string) =>
                serviceStatus(
                    { km: null, months },
                    { latestDateTime, latestReading: null, currentOdometer: null, firstRegistration: null },
                    now
                );
            expect(status(justBefore)).toBe(ServiceStatus.DUE_SOON);
            expect(status(dueAt)).toBe(ServiceStatus.OVERDUE);
        });
    });

    describe('both parts, every 15 000 km or 12 months from 40 000 km at 15.3.2026 10:00: whichever runs out first counts', () => {
        const both = { km: 15_000, months: 12 };
        const status = (currentOdometer: number, now: string, latestReading: number | null = 40_000) =>
            serviceStatus(both, { latestDateTime: '2026-03-15T10:00:00', latestReading, currentOdometer, firstRegistration: null }, now);

        it.each([
            ['neither is near', 45_000, '2026-06-01T00:00:00', ServiceStatus.OK],
            ['the distance is Due soon, the time is not', 54_500, '2026-06-01T00:00:00', ServiceStatus.DUE_SOON],
            ['the time is Due soon, the distance is not', 45_000, '2027-03-01T00:00:00', ServiceStatus.DUE_SOON],
            ['the distance has run out, the time is Due soon', 55_000, '2027-03-01T00:00:00', ServiceStatus.OVERDUE],
            ['the time has run out, the distance is OK', 45_000, '2027-03-15T10:00:00', ServiceStatus.OVERDUE]
        ])('when %s', (_, currentOdometer, now, expected) => {
            expect(status(currentOdometer, now)).toBe(expected);
        });

        it('counts the distance part from 0 km while no Expense of the Category has a reading', () => {
            expect(status(10_000, '2026-06-01T00:00:00', null)).toBe(ServiceStatus.OK);
            expect(status(14_500, '2026-06-01T00:00:00', null)).toBe(ServiceStatus.DUE_SOON);
            expect(status(90_000, '2026-06-01T00:00:00', null)).toBe(ServiceStatus.OVERDUE);
        });

        it('counts from the latest Expense, not the First registration, once the Category has one', () => {
            expect(
                serviceStatus(
                    both,
                    {
                        latestDateTime: '2026-03-15T10:00:00',
                        latestReading: 40_000,
                        currentOdometer: 45_000,
                        firstRegistration: '2010-01-01'
                    },
                    '2026-06-01T00:00:00'
                )
            ).toBe(ServiceStatus.OK);
        });
    });
});

describe('serviceRemaining', () => {
    const history = { latestDateTime: '2025-01-01T09:00:00', latestReading: 40_000, currentOdometer: 54_500, firstRegistration: null };

    it('gives the km and the days left until each part of the Service interval runs out', () => {
        // Due at 55 000 km and on 1.1.2027.
        expect(serviceRemaining({ km: 15_000, months: 24 }, history, NOW)).toEqual({ km: 500, days: 18 });
        expect(serviceRemaining({ km: 15_000, months: null }, history, NOW)).toEqual({ km: 500, days: null });
        expect(serviceRemaining({ km: null, months: 24 }, history, NOW)).toEqual({ km: null, days: 18 });
    });

    it('is negative once a part has run out', () => {
        expect(serviceRemaining({ km: 10_000, months: 12 }, history, NOW)).toEqual({ km: -4_500, days: -347 });
    });

    it('has nothing to count without a Service interval, without a reading of the Vehicle, or without a time to count from', () => {
        expect(serviceRemaining({ km: null, months: null }, history, NOW)).toEqual({ km: null, days: null });
        const nothing = { latestDateTime: null, latestReading: null, currentOdometer: null, firstRegistration: null };
        expect(serviceRemaining({ km: 15_000, months: 24 }, nothing, NOW)).toEqual({ km: null, days: null });
    });

    it('counts the km from 0 without a reading in the Category, and the days from the First registration without an Expense', () => {
        const noReading = { latestDateTime: '2025-01-01T09:00:00', latestReading: null, currentOdometer: 14_500, firstRegistration: null };
        expect(serviceRemaining({ km: 15_000, months: 24 }, noReading, NOW)).toEqual({ km: 500, days: 18 });
        const noExpenses = { latestDateTime: null, latestReading: null, currentOdometer: 14_500, firstRegistration: '2025-01-01' };
        expect(serviceRemaining({ km: 15_000, months: 24 }, noExpenses, NOW)).toEqual({ km: 500, days: 18 });
    });
});
