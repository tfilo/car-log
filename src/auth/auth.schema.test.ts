import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
    emailSchema,
    loginSchema,
    passwordResetRequestSchema,
    passwordResetSchema,
    passwordSchema,
    registrationCompleteSchema,
    registrationStartSchema,
    linkTokenSchema,
    usernameSchema
} from './auth.schema';

const REQUIRED = 'Toto pole je povinné.';
const INVALID_TOKEN = 'Neplatný odkaz.';

/** Values that are not a text. */
const NOT_A_TEXT = [undefined, null, 42, {}];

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

    it.each(NOT_A_TEXT)('rejects the non-text value %s as a required field', (value) => {
        expect(errorsOf(usernameSchema, value)).toEqual([REQUIRED]);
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

    it.each(NOT_A_TEXT)('rejects the non-text value %s as a required field', (value) => {
        expect(errorsOf(passwordSchema, value)).toEqual([REQUIRED]);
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

    it.each(NOT_A_TEXT)('rejects the non-text value %s as a required field', (value) => {
        expect(errorsOf(emailSchema, value)).toEqual([REQUIRED]);
    });
});

describe('every input schema', () => {
    const password = 'Abcdefghij12';
    const registration = { token: 'abc', username: 'jana', password, passwordConfirmation: password };
    const reset = { token: 'abc', password, passwordConfirmation: password };
    const schemas: [string, z.ZodType, Record<string, string>][] = [
        ['registrationStartSchema', registrationStartSchema, { email: 'jana@example.com' }],
        ['linkTokenSchema', linkTokenSchema, { token: 'abc' }],
        ['registrationCompleteSchema', registrationCompleteSchema, registration],
        ['passwordResetRequestSchema', passwordResetRequestSchema, { identifier: 'jana' }],
        ['passwordResetSchema', passwordResetSchema, reset],
        ['loginSchema', loginSchema, { identifier: 'jana', password }]
    ];
    const fields = schemas.flatMap(([name, schema, valid]) => Object.keys(valid).map((field) => ({ name, schema, valid, field })));

    it.each(schemas)('%s rejects an input that is missing or not an object with a clear message', (_, schema) => {
        for (const value of [undefined, null, 42, 'jana', []]) {
            expect(schema.safeParse(value).error?.issues).toMatchObject([{ path: [], message: 'Neplatné údaje.' }]);
        }
    });

    it.each(fields)('$name rejects a value for $field that is missing or not a text with a clear message', ({ schema, valid, field }) => {
        const message = field === 'token' ? INVALID_TOKEN : REQUIRED;
        const withoutField = { ...valid };
        delete withoutField[field];

        for (const value of [withoutField, ...NOT_A_TEXT.map((notText) => ({ ...valid, [field]: notText }))]) {
            expect(schema.safeParse(value).error?.issues).toMatchObject([{ path: [field], message }]);
        }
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
        expect(loginSchema.safeParse(value).error?.issues).toMatchObject([{ path: [field], message: REQUIRED }]);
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
});

describe('linkTokenSchema', () => {
    it('accepts a token from a link', () => {
        expect(errorsOf(linkTokenSchema, { token: 'abc_DEF-123' })).toEqual([]);
    });

    it('accepts a token of 200 characters', () => {
        expect(errorsOf(linkTokenSchema, { token: 'a'.repeat(200) })).toEqual([]);
    });

    it.each(['', 'a'.repeat(201)])('rejects the token "%s" for its length', (token) => {
        expect(errorsOf(linkTokenSchema, { token })).toEqual([INVALID_TOKEN]);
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
        expect(errorsOf(passwordResetRequestSchema, { identifier })).toEqual([REQUIRED]);
    });

    it('accepts an identifier of 254 characters and rejects one of 255', () => {
        expect(errorsOf(passwordResetRequestSchema, { identifier: 'a'.repeat(254) })).toEqual([]);
        expect(errorsOf(passwordResetRequestSchema, { identifier: 'a'.repeat(255) })).toEqual([
            'Používateľské meno alebo e-mail môže mať najviac 254 znakov.'
        ]);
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

    it.each(['', 'a'.repeat(201)])('rejects the token "%s" for its length', (token) => {
        expect(errorsOf(passwordResetSchema, { ...valid, token })).toEqual([INVALID_TOKEN]);
    });
});
