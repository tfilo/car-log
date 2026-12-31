import { describe, expect, it } from 'vitest';
import { confirmsUsername, createUserSchema, deleteUserSchema, userIdSchema, userRoleSchema } from './users.schema';

const INVALID_USER_ID = 'Neplatný identifikátor používateľa.';
const INVALID_ROLE = 'Vyberte rolu Používateľ alebo Správca.';
const REQUIRED = 'Toto pole je povinné.';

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
        ['null', null],
        ['a missing userId', undefined]
    ])('rejects %s with a clear message', (_, userId) => {
        expect(userIdSchema.safeParse({ userId }).error?.issues).toMatchObject([{ path: ['userId'], message: INVALID_USER_ID }]);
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
        ['an email without a domain', { email: 'peter@' }, 'email', 'Zadajte platnú e-mailovú adresu.'],
        ['an email with two @', { email: 'peter@@example.com' }, 'email', 'Zadajte platnú e-mailovú adresu.'],
        ['an empty email', { email: '' }, 'email', 'Zadajte platnú e-mailovú adresu.'],
        [
            'an email longer than 254 characters',
            { email: `${'p'.repeat(64)}@${'e'.repeat(186)}.com` },
            'email',
            'E-mailová adresa môže mať najviac 254 znakov.'
        ],
        ['a username that is too short', { username: 'pe' }, 'username', 'Používateľské meno musí mať 3 až 32 znakov.'],
        ['a username that is too long', { username: 'p'.repeat(33) }, 'username', 'Používateľské meno musí mať 3 až 32 znakov.'],
        [
            'a username with an uppercase letter',
            { username: 'Peter' },
            'username',
            'Používateľské meno môže obsahovať iba malé písmená a-z, číslice a znaky . _ -'
        ],
        [
            'a username with a space',
            { username: 'pet er' },
            'username',
            'Používateľské meno môže obsahovať iba malé písmená a-z, číslice a znaky . _ -'
        ]
    ])('rejects %s with a clear message on that field', (_, change, field, message) => {
        expect(createUserSchema.safeParse({ ...valid, ...change }).error?.issues).toMatchObject([{ path: [field], message }]);
    });

    // The Role comes from a fixed list on the page, so only a forged request sends another value.
    it.each([
        ['an unknown Role', 'OWNER'],
        ['a Role in lowercase', 'admin'],
        ['an empty Role', ''],
        ['a number for the Role', 1]
    ])('rejects %s with a clear message on the role field', (_, role) => {
        expect(createUserSchema.safeParse({ ...valid, role }).error?.issues).toMatchObject([{ path: ['role'], message: INVALID_ROLE }]);
    });

    it.each([
        ['email', REQUIRED],
        ['username', REQUIRED],
        ['role', INVALID_ROLE]
    ])('rejects a missing %s with a clear message on that field', (key, message) => {
        const input: Record<string, string> = { ...valid };
        delete input[key];
        expect(createUserSchema.safeParse(input).error?.issues).toMatchObject([{ path: [key], message }]);
    });
});

describe('userRoleSchema', () => {
    it.each(['USER', 'ADMIN'])('accepts the Role %s', (role) => {
        expect(userRoleSchema.safeParse({ userId: USER_ID, role }).success).toBe(true);
    });

    it.each([
        ['an unknown Role', { userId: USER_ID, role: 'OWNER' }, 'role', INVALID_ROLE],
        ['a Role in lowercase', { userId: USER_ID, role: 'user' }, 'role', INVALID_ROLE],
        ['a missing Role', { userId: USER_ID }, 'role', INVALID_ROLE],
        ['a malformed userId', { userId: 'peter', role: 'USER' }, 'userId', INVALID_USER_ID],
        ['a missing userId', { role: 'USER' }, 'userId', INVALID_USER_ID]
    ])('rejects %s with a clear message on that field', (_, input, field, message) => {
        expect(userRoleSchema.safeParse(input).error?.issues).toMatchObject([{ path: [field], message }]);
    });
});

describe('deleteUserSchema', () => {
    it('rejects an empty username, saying the field is required', () => {
        expect(deleteUserSchema.safeParse({ userId: USER_ID, username: '' }).error?.issues).toMatchObject([
            { path: ['username'], message: REQUIRED }
        ]);
    });

    it('accepts a userId and the typed username as it is, without trimming it', () => {
        expect(deleteUserSchema.parse({ userId: USER_ID, username: ' peter ' })).toEqual({ userId: USER_ID, username: ' peter ' });
    });

    it('accepts a username of 32 characters, the longest any User has', () => {
        expect(deleteUserSchema.safeParse({ userId: USER_ID, username: 'p'.repeat(32) }).success).toBe(true);
    });

    it.each([
        [
            'a username longer than any User has',
            { userId: USER_ID, username: 'p'.repeat(33) },
            'username',
            'Používateľské meno môže mať najviac 32 znakov.'
        ],
        ['a missing username', { userId: USER_ID }, 'username', REQUIRED],
        ['a number for the username', { userId: USER_ID, username: 42 }, 'username', REQUIRED],
        ['a malformed userId', { userId: 'peter', username: 'peter' }, 'userId', INVALID_USER_ID]
    ])('rejects %s with a clear message on that field', (_, input, field, message) => {
        expect(deleteUserSchema.safeParse(input).error?.issues).toMatchObject([{ path: [field], message }]);
    });
});

describe('confirmsUsername', () => {
    it('accepts the same username', () => {
        expect(confirmsUsername('peter', 'peter')).toBe(true);
    });

    it.each([
        ['a part of the username', 'pete'],
        ['another username', 'fero'],
        ['the username in other letter case', 'Peter'],
        ['the username with surrounding spaces', ' peter '],
        ['an empty text', '']
    ])('refuses %s', (_, typed) => {
        expect(confirmsUsername(typed, 'peter')).toBe(false);
    });
});
