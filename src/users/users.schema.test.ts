import { describe, expect, it } from 'vitest';
import { createUserSchema, deleteUserSchema, userIdSchema, userRoleSchema } from './users.schema';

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

const USER_ID = '0193a5e2-7c1d-7000-8000-000000000000';

describe('createUserSchema', () => {
    const valid = { email: 'peter@example.com', username: 'peter', role: 'USER' };

    it('accepts an email, a username and a Role, and trims the email', () => {
        expect(createUserSchema.parse({ ...valid, email: '  peter@example.com ', role: 'ADMIN' })).toEqual({
            email: 'peter@example.com',
            username: 'peter',
            role: 'ADMIN'
        });
    });

    it.each([
        ['an email without a domain', { email: 'peter@' }],
        ['an email with two @', { email: 'peter@@example.com' }],
        ['an empty email', { email: '' }],
        ['a username that is too short', { username: 'pe' }],
        ['a username that is too long', { username: 'p'.repeat(33) }],
        ['a username with an uppercase letter', { username: 'Peter' }],
        ['a username with a space', { username: 'pet er' }],
        ['an unknown Role', { role: 'OWNER' }],
        ['a Role in lowercase', { role: 'admin' }],
        ['an empty Role', { role: '' }]
    ])('rejects %s', (_, change) => {
        expect(createUserSchema.safeParse({ ...valid, ...change }).success).toBe(false);
    });

    it.each(['email', 'username', 'role'])('rejects a missing %s', (key) => {
        const input: Record<string, string> = { ...valid };
        delete input[key];
        expect(createUserSchema.safeParse(input).success).toBe(false);
    });
});

describe('userRoleSchema', () => {
    it.each(['USER', 'ADMIN'])('accepts the Role %s', (role) => {
        expect(userRoleSchema.safeParse({ userId: USER_ID, role }).success).toBe(true);
    });

    it.each([
        ['an unknown Role', { userId: USER_ID, role: 'OWNER' }],
        ['a missing Role', { userId: USER_ID }],
        ['a malformed userId', { userId: 'peter', role: 'USER' }]
    ])('rejects %s', (_, input) => {
        expect(userRoleSchema.safeParse(input).success).toBe(false);
    });
});

describe('deleteUserSchema', () => {
    it('accepts a userId and the typed username as it is, without trimming it', () => {
        expect(deleteUserSchema.parse({ userId: USER_ID, username: ' peter ' })).toEqual({ userId: USER_ID, username: ' peter ' });
    });

    it.each([
        ['an empty username', { userId: USER_ID, username: '' }],
        ['a username longer than any User has', { userId: USER_ID, username: 'p'.repeat(33) }],
        ['a missing username', { userId: USER_ID }],
        ['a number for the username', { userId: USER_ID, username: 42 }],
        ['a malformed userId', { userId: 'peter', username: 'peter' }]
    ])('rejects %s', (_, input) => {
        expect(deleteUserSchema.safeParse(input).success).toBe(false);
    });
});
