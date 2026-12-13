import { describe, expect, it } from 'vitest';
import { unitPrice } from './unit-price';

describe('unitPrice', () => {
    it.each([
        ['65.20', '40.5', '1.610'],
        ['100', '3', '33.333'],
        ['2', '3', '0.667'],
        ['0', '12.345', '0.000'],
        ['99999999.99', '0.001', '99999999990.000'],
        ['1.5', '1', '1.500']
    ])('divides a total cost of %s by an amount of %s, rounded half up to %s', (totalCost, amount, expected) => {
        expect(unitPrice(totalCost, amount)).toBe(expected);
    });

    it.each([
        ['0.01', '20', '0.001'],
        ['0.03', '20', '0.002'],
        ['0.01', '8', '0.001']
    ])('rounds a half thousandth up: %s / %s is %s', (totalCost, amount, expected) => {
        expect(unitPrice(totalCost, amount)).toBe(expected);
    });

    it.each([
        ['an amount of 0', '10', '0'],
        ['an amount of 0.000', '10', '0.000']
    ])('has no Unit price for %s', (_, totalCost, amount) => {
        expect(unitPrice(totalCost, amount)).toBeNull();
    });

    it.each([
        ['a negative cost', '-1', '1'],
        ['a cost with 3 decimals', '1.234', '1'],
        ['an amount with 4 decimals', '1', '1.2345'],
        ['a comma', '1,5', '1'],
        ['text', 'abc', '1'],
        ['an empty amount', '1', '']
    ])('refuses %s', (_, totalCost, amount) => {
        expect(() => unitPrice(totalCost, amount)).toThrow(/Expected/);
    });
});
