import { describe, expect, it } from 'vitest';
import { errorKeyFor } from './error-key';

describe('errorKeyFor', () => {
    const errorKey = errorKeyFor<'FUEL_IN_USE'>('vehicles');

    it('puts a domain code under the errors of the module', () => {
        expect(errorKey('FUEL_IN_USE')).toBe('vehicles.errors.FUEL_IN_USE');
    });

    it('puts an unexpected failure there too', () => {
        expect(errorKey('UNEXPECTED')).toBe('vehicles.errors.UNEXPECTED');
    });

    it('accepts no other code', () => {
        // @ts-expect-error a code of another module fails the typecheck
        errorKey('USERNAME_TAKEN');
    });
});
