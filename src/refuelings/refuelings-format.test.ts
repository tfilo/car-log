import { describe, expect, it } from 'vitest';
import { Fuel } from '../generated/prisma/enums';
import { i18n } from '../i18n';
import { RefuelingsErrorCode } from './refuelings.errors';
import { refuelingsErrorMessage } from './refuelings-error-message';
import {
    formatAmount,
    formatConsumption,
    formatCost,
    formatDateTime,
    formatOdometer,
    formatUnitPrice,
    toTypedDecimal
} from './refuelings-format';

// sk-SK separates thousands with a no-break space.
const NBSP = ' ';

describe('Slovak formatting', () => {
    it('shows a wall-clock date and time as day.month.year hours:minutes, without leading zeros on the date', () => {
        expect(formatDateTime('2026-03-01T14:05:00')).toBe('1.3.2026 14:05');
        expect(formatDateTime('2026-12-31T09:00:00')).toBe('31.12.2026 09:00');
    });

    it('adds the seconds when they are not 0, so two records in the same minute can be told apart', () => {
        expect(formatDateTime('2026-12-31T09:00:59')).toBe('31.12.2026 09:00:59');
        expect(formatDateTime('2026-03-01T14:05:01')).toBe('1.3.2026 14:05:01');
    });

    it.each([['2026-02-30T10:00:00'], ['2026-03-01'], ['01.03.2026 10:00:00'], ['']])(
        'refuses %j, which is no wall-clock date and time',
        (value) => {
            expect(() => formatDateTime(value)).toThrow(/Expected a date and time/);
        }
    );

    it('formats numbers the sk-SK way', () => {
        expect(formatOdometer(50120)).toBe(`50${NBSP}120${NBSP}km`);
        expect(formatAmount('40.500', Fuel.DIESEL)).toBe(`40,5${NBSP}l`);
        expect(formatAmount('1234.125', Fuel.ELECTRICITY)).toBe(`1${NBSP}234,125${NBSP}kWh`);
        expect(formatCost('1065.20')).toBe(`1${NBSP}065,20${NBSP}€`);
        expect(formatUnitPrice('1.610', Fuel.PETROL)).toBe(`1,610${NBSP}€/l`);
        expect(formatUnitPrice('0.950', Fuel.CNG)).toBe(`0,950${NBSP}€/kg`);
        expect(formatConsumption('5.60', Fuel.PETROL)).toBe(`5,60${NBSP}l/100${NBSP}km`);
        expect(formatConsumption('16.25', Fuel.ELECTRICITY)).toBe(`16,25${NBSP}kWh/100${NBSP}km`);
        expect(formatConsumption('4.00', Fuel.HYDROGEN)).toBe(`4,00${NBSP}kg/100${NBSP}km`);
    });

    it('turns a stored decimal back into what the User would type', () => {
        expect(toTypedDecimal('40.500')).toBe('40,5');
        expect(toTypedDecimal('65.20')).toBe('65,2');
        expect(toTypedDecimal('25.00')).toBe('25');
        expect(toTypedDecimal('100.000')).toBe('100');
    });
});

describe('refuelingsErrorMessage', () => {
    it('names the record an Odometer reading conflicts with', () => {
        const conflict = { kind: 'REFUELING', dateTime: '2026-03-01T14:05:00', odometer: 50120 } as const;

        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.ODOMETER_TOO_LOW, conflict)).toBe(
            `Musí byť ≥ 50${NBSP}120 km (tankovanie 1.3.2026 14:05)`
        );
        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.ODOMETER_TOO_HIGH, conflict)).toBe(
            `Musí byť ≤ 50${NBSP}120 km (tankovanie 1.3.2026 14:05)`
        );
    });

    it('tells apart two records in the same minute by their seconds', () => {
        const conflict = { kind: 'REFUELING', dateTime: '2026-03-01T14:05:30', odometer: 50120 } as const;

        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.ODOMETER_TOO_LOW, conflict)).toBe(
            `Musí byť ≥ 50${NBSP}120 km (tankovanie 1.3.2026 14:05:30)`
        );
    });

    it('translates every other refusal by its code alone', () => {
        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.DUPLICATE)).toBe(
            'Tankovanie tohto paliva s rovnakým dátumom a časom už existuje.'
        );
        expect(refuelingsErrorMessage(i18n.t, 'UNEXPECTED')).toBe('Niečo sa pokazilo. Skúste to znova o chvíľu.');
    });
});
