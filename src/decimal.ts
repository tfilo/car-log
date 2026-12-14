// Exact decimal maths on whole numbers, for the stored decimals (amounts, costs) and the figures worked out from them
// (Unit price, Consumption, Cost per 100 km), so no floating point rounding creeps in.

/** The decimal `value` (0 or more, up to `decimals` places after a dot) as a whole number of its smallest unit. */
export function toScaled(value: string, decimals: number, what: string): bigint {
    const match = new RegExp(`^(\\d+)(?:\\.(\\d{1,${decimals}}))?$`).exec(value);
    if (!match) {
        throw new Error(`Expected ${what} with up to ${decimals} decimals, got "${value}"`);
    }
    return BigInt(match[1] + (match[2] ?? '').padEnd(decimals, '0'));
}

/** A whole number of the smallest unit, `decimals` places after the dot, as a decimal string such as `40.500`. */
export function fromScaled(value: bigint, decimals: number): string {
    const scale = 10n ** BigInt(decimals);
    return `${value / scale}.${String(value % scale).padStart(decimals, '0')}`;
}

/** `numerator / denominator` of whole numbers 0 or more, rounded half up to a whole number. */
export function divideHalfUp(numerator: bigint, denominator: bigint): bigint {
    // Twice the quotient, so that half rounds up in integer division.
    return ((numerator * 2n) / denominator + 1n) / 2n;
}
