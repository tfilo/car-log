// The Unit price of a Refueling: its total cost divided by its amount. It is never stored, but worked out here, both
// live in the Refueling form and for the list. Exact decimal maths on integers, so no floating point rounding creeps in.

import { divideHalfUp, fromScaled, toScaled } from '../decimal';

/**
 * The cost of one unit of Fuel, in EUR rounded half up to 3 decimals, as a string such as `1.610`. Null when the amount
 * is 0, which a saved Refueling never has but a half-filled form can.
 */
export function unitPrice(totalCost: string, amount: string): string | null {
    const cents = toScaled(totalCost, 2, 'a total cost');
    const thousandths = toScaled(amount, 3, 'an amount');
    if (thousandths === 0n) {
        return null;
    }
    // (cents / 100) / (thousandths / 1000), in thousandths of a EUR.
    return fromScaled(divideHalfUp(cents * 10_000n, thousandths), 3);
}
