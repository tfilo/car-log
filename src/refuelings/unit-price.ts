// The Unit price of a Refueling: its total cost divided by its amount. It is never stored, but worked out here, both
// live in the Refueling form and for the list. Exact decimal maths on integers, so no floating point rounding creeps in.

/** A total cost in EUR as stored: 0 or more, up to 2 decimals, with a dot. */
const COST = /^(\d+)(?:\.(\d{1,2}))?$/;
/** An amount as stored: 0 or more, up to 3 decimals, with a dot. */
const AMOUNT = /^(\d+)(?:\.(\d{1,3}))?$/;

/** The decimal `value` as a whole number of its smallest unit, `decimals` places after the dot. */
function toScaled(value: string, pattern: RegExp, decimals: number, what: string): bigint {
    const match = pattern.exec(value);
    if (!match) {
        throw new Error(`Expected ${what} with up to ${decimals} decimals, got "${value}"`);
    }
    return BigInt(match[1] + (match[2] ?? '').padEnd(decimals, '0'));
}

/**
 * The cost of one unit of Fuel, in EUR rounded half up to 3 decimals, as a string such as `1.610`. Null when the amount
 * is 0, which a saved Refueling never has but a half-filled form can.
 */
export function unitPrice(totalCost: string, amount: string): string | null {
    const cents = toScaled(totalCost, COST, 2, 'a total cost');
    const thousandths = toScaled(amount, AMOUNT, 3, 'an amount');
    if (thousandths === 0n) {
        return null;
    }
    // (cents / 100) / (thousandths / 1000) in thousandths of a EUR, times 2 so that half rounds up in integer division.
    const doubled = (cents * 20_000n) / thousandths;
    const price = (doubled + 1n) / 2n;
    const whole = price / 1000n;
    const fraction = String(price % 1000n).padStart(3, '0');
    return `${whole}.${fraction}`;
}
