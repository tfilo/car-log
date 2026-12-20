import { describe, expect, it } from 'vitest';
import { Fuel } from '../generated/prisma/enums';
import { i18n } from '../i18n';
import { RefuelingsErrorCode } from './refuelings.errors';
import { refuelingsErrorMessage } from './refuelings-error-message';
import { NBSP } from '../format';
import { formatAmount, formatConsumption, formatUnitPrice } from './refuelings-format';

describe('Refueling formatting', () => {
    it("formats amounts, Unit prices and Consumption in the Fuel's unit, the sk-SK way", () => {
        expect(formatAmount('40.500', Fuel.DIESEL)).toBe(`40,5${NBSP}l`);
        expect(formatAmount('1234.125', Fuel.ELECTRICITY)).toBe(`1${NBSP}234,125${NBSP}kWh`);
        expect(formatUnitPrice('1.610', Fuel.PETROL)).toBe(`1,610${NBSP}€/l`);
        expect(formatUnitPrice('0.950', Fuel.CNG)).toBe(`0,950${NBSP}€/kg`);
        expect(formatConsumption('5.60', Fuel.PETROL)).toBe(`5,60${NBSP}l/100${NBSP}km`);
        expect(formatConsumption('16.25', Fuel.ELECTRICITY)).toBe(`16,25${NBSP}kWh/100${NBSP}km`);
        expect(formatConsumption('4.00', Fuel.HYDROGEN)).toBe(`4,00${NBSP}kg/100${NBSP}km`);
    });
});

describe('refuelingsErrorMessage', () => {
    it('names the record an Odometer reading conflicts with', () => {
        const conflict = { kind: 'REFUELING', dateTime: '2026-03-01T14:05:00', odometer: 50120 } as const;

        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.ODOMETER_TOO_LOW, conflict)).toBe(
            `Musí byť ≥ 50${NBSP}120 km (tankovanie 01.03.2026 14:05:00)`
        );
        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.ODOMETER_TOO_HIGH, conflict)).toBe(
            `Musí byť ≤ 50${NBSP}120 km (tankovanie 01.03.2026 14:05:00)`
        );
    });

    it('tells apart two records in the same minute by their seconds', () => {
        const conflict = { kind: 'REFUELING', dateTime: '2026-03-01T14:05:30', odometer: 50120 } as const;

        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.ODOMETER_TOO_LOW, conflict)).toBe(
            `Musí byť ≥ 50${NBSP}120 km (tankovanie 01.03.2026 14:05:30)`
        );
    });

    it('translates every other refusal by its code alone', () => {
        expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.DUPLICATE)).toBe(
            'Tankovanie tohto paliva s rovnakým dátumom a časom už existuje.'
        );
        expect(refuelingsErrorMessage(i18n.t, 'UNEXPECTED')).toBe('Niečo sa pokazilo. Skúste to znova o chvíľu.');
    });
});
