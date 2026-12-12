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
        ['an empty Role', '']
    ])('rejects %s on the role field', (_, role) => {
        expect(createUserSchema.safeParse({ ...valid, role }).error?.issues).toMatchObject([{ path: ['role'] }]);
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
    it('rejects an empty username, saying the field is required', () => {
        expect(deleteUserSchema.safeParse({ userId: USER_ID, username: '' }).error?.issues).toMatchObject([
            { path: ['username'], message: 'Toto pole je povinné.' }
        ]);
    });

    it('accepts a userId and the typed username as it is, without trimming it', () => {
        expect(deleteUserSchema.parse({ userId: USER_ID, username: ' peter ' })).toEqual({ userId: USER_ID, username: ' peter ' });
    });

    it.each([
        ['a username longer than any User has', { userId: USER_ID, username: 'p'.repeat(33) }],
        ['a missing username', { userId: USER_ID }],
        ['a number for the username', { userId: USER_ID, username: 42 }],
        ['a malformed userId', { userId: 'peter', username: 'peter' }]
    ])('rejects %s', (_, input) => {
        expect(deleteUserSchema.safeParse(input).success).toBe(false);
    });
});
