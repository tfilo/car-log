import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
    emailSchema,
    loginSchema,
    passwordResetRequestSchema,
    passwordResetSchema,
    passwordSchema,
    registrationCompleteSchema,
    linkTokenSchema,
    usernameSchema
} from './auth.schema';

function errorsOf(schema: z.ZodType, value: unknown): string[] {
    const result = schema.safeParse(value);
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('usernameSchema', () => {
    it.each(['abc', 'jana.novakova', 'j_n-1.2', 'a'.repeat(32)])('accepts %s', (value) => {
        expect(errorsOf(usernameSchema, value)).toEqual([]);
    });

    it.each(['ab', 'a'.repeat(33), ''])('rejects "%s" for its length', (value) => {
        expect(errorsOf(usernameSchema, value)).toContain('Používateľské meno musí mať 3 až 32 znakov.');
    });

    it.each(['Jana', 'jana novak', 'jana@home', 'žofia', 'jana\n'])('rejects "%s" for its characters', (value) => {
        expect(errorsOf(usernameSchema, value)).toContain('Používateľské meno môže obsahovať iba malé písmená a-z, číslice a znaky . _ -');
    });

    it.each([undefined, null, 42])('rejects the non-text value %s as a required field', (value) => {
        expect(errorsOf(usernameSchema, value)).toEqual(['Toto pole je povinné.']);
    });
});

describe('passwordSchema', () => {
    it.each(['Abcdefghij12', 'A1' + 'b'.repeat(126), 'Secret!@#$%^&*9x'])('accepts %s', (value) => {
        expect(errorsOf(passwordSchema, value)).toEqual([]);
    });

    it('rejects 11 characters and 129 characters', () => {
        expect(errorsOf(passwordSchema, 'Abcdefghi12')).toContain('Heslo musí mať aspoň 12 znakov.');
        expect(errorsOf(passwordSchema, 'A1' + 'b'.repeat(127))).toContain('Heslo môže mať najviac 128 znakov.');
    });

    it('requires a lowercase letter, an uppercase letter and a digit', () => {
        expect(errorsOf(passwordSchema, 'ABCDEFGHIJ12')).toEqual(['Heslo musí obsahovať aspoň jedno malé písmeno.']);
        expect(errorsOf(passwordSchema, 'abcdefghij12')).toEqual(['Heslo musí obsahovať aspoň jedno veľké písmeno.']);
        expect(errorsOf(passwordSchema, 'Abcdefghijkl')).toEqual(['Heslo musí obsahovať aspoň jednu číslicu.']);
    });

    it.each(['Abcdefghij12 ', 'Abcdefghij12?', 'Abcdéfghij12', 'Abcdefghij12-'])(
        'rejects "%s" for a character outside the allowed set',
        (value) => {
            expect(errorsOf(passwordSchema, value)).toEqual(['Heslo môže obsahovať iba písmená a-z, A-Z, číslice a znaky !@#$%^&*']);
        }
    );

    it.each([undefined, null, 42])('rejects the non-text value %s as a required field', (value) => {
        expect(errorsOf(passwordSchema, value)).toEqual(['Toto pole je povinné.']);
    });
});

describe('emailSchema', () => {
    it('accepts an email and trims surrounding spaces', () => {
        expect(emailSchema.parse('  Jana@Example.com ')).toBe('Jana@Example.com');
    });

    it.each(['', 'jana', 'jana@', '@example.com', 'jana@example', 'jana novak@example.com'])('rejects "%s"', (value) => {
        expect(errorsOf(emailSchema, value)).toEqual(['Zadajte platnú e-mailovú adresu.']);
    });

    it('rejects an email longer than 254 characters', () => {
        expect(errorsOf(emailSchema, `${'a'.repeat(64)}@${'b'.repeat(186)}.com`)).toEqual([
            'E-mailová adresa môže mať najviac 254 znakov.'
        ]);
    });

    it.each([undefined, null, 42])('rejects the non-text value %s as a required field', (value) => {
        expect(errorsOf(emailSchema, value)).toEqual(['Toto pole je povinné.']);
    });
});

describe('registrationCompleteSchema', () => {
    const valid = { token: 'abc', username: 'jana', password: 'Abcdefghij12', passwordConfirmation: 'Abcdefghij12' };

    it('accepts matching passwords', () => {
        expect(errorsOf(registrationCompleteSchema, valid)).toEqual([]);
    });

    it('rejects a confirmation that differs from the password, on the confirmation field', () => {
        const result = registrationCompleteSchema.safeParse({ ...valid, passwordConfirmation: 'Abcdefghij13' });

        expect(result.error?.issues).toMatchObject([{ path: ['passwordConfirmation'], message: 'Heslá sa nezhodujú.' }]);
    });
});

describe('loginSchema', () => {
    it('accepts a username or an email and trims the identifier', () => {
        expect(loginSchema.parse({ identifier: ' jana ', password: 'x' })).toEqual({ identifier: 'jana', password: 'x' });
    });

    it.each([
        [{ identifier: '', password: 'x' }, 'identifier'],
        [{ identifier: '   ', password: 'x' }, 'identifier'],
        [{ identifier: 'jana', password: '' }, 'password']
    ])('rejects %j as missing its %s', (value, field) => {
        expect(loginSchema.safeParse(value).error?.issues).toMatchObject([{ path: [field], message: 'Toto pole je povinné.' }]);
    });

    it('accepts an identifier of 254 characters and a password of 128 characters', () => {
        expect(errorsOf(loginSchema, { identifier: 'a'.repeat(254), password: 'a'.repeat(128) })).toEqual([]);
    });

    it.each([
        [{ identifier: 'a'.repeat(255), password: 'x' }, 'identifier', 'Používateľské meno alebo e-mail môže mať najviac 254 znakov.'],
        [{ identifier: 'jana', password: 'a'.repeat(129) }, 'password', 'Heslo môže mať najviac 128 znakov.']
    ])('rejects %j for the length of its %s', (value, field, message) => {
        expect(loginSchema.safeParse(value).error?.issues).toMatchObject([{ path: [field], message }]);
    });

    it.each([
        [{ identifier: 42, password: 'x' }, 'identifier'],
        [{ identifier: 'jana' }, 'password']
    ])('rejects %j for its %s', (value, field) => {
        expect(loginSchema.safeParse(value).error?.issues).toMatchObject([{ path: [field] }]);
    });
});

describe('linkTokenSchema', () => {
    it('accepts a token from a link', () => {
        expect(errorsOf(linkTokenSchema, { token: 'abc_DEF-123' })).toEqual([]);
    });

    it.each([{ token: '' }, { token: 'a'.repeat(201) }, { token: 42 }, {}])('rejects %j', (value) => {
        expect(errorsOf(linkTokenSchema, value)).not.toEqual([]);
    });
});

describe('passwordResetRequestSchema', () => {
    it.each(['jana', 'jana@example.com'])('accepts the username or email %s', (identifier) => {
        expect(errorsOf(passwordResetRequestSchema, { identifier })).toEqual([]);
    });

    it('trims surrounding spaces', () => {
        expect(passwordResetRequestSchema.parse({ identifier: '  jana  ' })).toEqual({ identifier: 'jana' });
    });

    it.each(['', '   '])('requires a value, rejecting "%s"', (identifier) => {
        expect(errorsOf(passwordResetRequestSchema, { identifier })).toContain('Toto pole je povinné.');
    });

    it('accepts an identifier of 254 characters and rejects one of 255', () => {
        expect(errorsOf(passwordResetRequestSchema, { identifier: 'a'.repeat(254) })).toEqual([]);
        expect(errorsOf(passwordResetRequestSchema, { identifier: 'a'.repeat(255) })).toEqual([
            'Používateľské meno alebo e-mail môže mať najviac 254 znakov.'
        ]);
    });

    it.each([{}, { identifier: 42 }])('rejects the malformed input %j', (value) => {
        expect(errorsOf(passwordResetRequestSchema, value)).not.toEqual([]);
    });
});

describe('passwordResetSchema', () => {
    const valid = { token: 'abc', password: 'Abcdefghij12', passwordConfirmation: 'Abcdefghij12' };

    it('accepts a token and matching passwords that follow the password rules', () => {
        expect(errorsOf(passwordResetSchema, valid)).toEqual([]);
    });

    it('applies the password rules to the new password', () => {
        expect(errorsOf(passwordResetSchema, { ...valid, password: 'abcdefghij12', passwordConfirmation: 'abcdefghij12' })).toEqual([
            'Heslo musí obsahovať aspoň jedno veľké písmeno.'
        ]);
    });

    it('rejects a confirmation that differs from the password, on the confirmation field', () => {
        const result = passwordResetSchema.safeParse({ ...valid, passwordConfirmation: 'Abcdefghij13' });

        expect(result.error?.issues).toMatchObject([{ path: ['passwordConfirmation'], message: 'Heslá sa nezhodujú.' }]);
    });

    it.each([
        { ...valid, token: '' },
        { ...valid, token: 'a'.repeat(201) },
        { password: valid.password, passwordConfirmation: valid.password }
    ])('rejects a missing or malformed token in %j', (value) => {
        expect(errorsOf(passwordResetSchema, value)).not.toEqual([]);
    });
});
