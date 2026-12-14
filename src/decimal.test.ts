import { describe, expect, it } from 'vitest';
import { toScaled } from './decimal';

describe('toScaled', () => {
    it.each([
        ['40.5', 3, 40_500n],
        ['40.500', 3, 40_500n],
        ['7', 3, 7_000n],
        ['0.005', 3, 5n],
        ['0', 3, 0n],
        ['15.50', 2, 1_550n],
        ['15.5', 2, 1_550n],
        ['99999999.99', 2, 9_999_999_999n]
    ])('reads %s with up to %i decimals as %s', (value, decimals, expected) => {
        expect(toScaled(value, decimals, 'a value')).toBe(expected);
    });

    it.each([
        ['too many decimals', '1.2345', 3],
        ['too many decimals for a cost', '15.505', 2],
        ['a comma', '1,5', 3],
        ['a negative value', '-1', 3],
        ['a dot without decimals', '1.', 3],
        ['decimals without a whole part', '.5', 3],
        ['text', 'abc', 3],
        ['an empty value', '', 3]
    ])('refuses %s', (_, value, decimals) => {
        expect(() => toScaled(value, decimals, 'an amount')).toThrow(`Expected an amount with up to ${decimals} decimals, got "${value}"`);
    });
});
