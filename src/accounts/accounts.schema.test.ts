import { describe, expect, it } from 'vitest';
import { userIdSchema } from './accounts.schema';

describe('userIdSchema', () => {
    it('accepts a UUID', () => {
        expect(userIdSchema.safeParse({ userId: '0193a5e2-7c1d-7000-8000-000000000000' }).success).toBe(true);
    });

    it.each([
        ['an empty string', ''],
        ['a UUID with a missing digit', '0193a5e2-7c1d-7000-8000-00000000000'],
        ['a UUID with an extra part', '0193a5e2-7c1d-7000-8000-000000000000-1'],
        ['a UUID with a non-hex character', '0193a5e2-7c1d-7000-8000-00000000000g'],
        ['a UUID without dashes', '0193a5e27c1d70008000000000000000'],
        ['a username', 'peter'],
        ['a number', 42],
        ['null', null]
    ])('rejects %s', (_, userId) => {
        expect(userIdSchema.safeParse({ userId }).success).toBe(false);
    });

    it('rejects a missing userId', () => {
        expect(userIdSchema.safeParse({}).success).toBe(false);
    });
});
