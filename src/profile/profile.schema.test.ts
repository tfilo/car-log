import { describe, expect, it } from 'vitest';
import { emailChangeSchema, passwordChangeSchema, usernameChangeSchema } from './profile.schema';

const REQUIRED = 'Toto pole je povinné.';
const NEW_PASSWORD = 'Zyxwvutsrq98';

describe('passwordChangeSchema', () => {
    const valid = { currentPassword: 'anything', password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD };

    it('accepts any current password and a new one that follows the password rules, typed twice', () => {
        expect(passwordChangeSchema.parse(valid)).toEqual(valid);
    });

    it.each([
        ['an empty current password', { currentPassword: '' }, 'currentPassword', REQUIRED],
        ['a missing current password', { currentPassword: undefined }, 'currentPassword', REQUIRED],
        [
            'a current password longer than 128 characters',
            { currentPassword: 'a'.repeat(129) },
            'currentPassword',
            'Heslo môže mať najviac 128 znakov.'
        ],
        [
            'a new password shorter than 12 characters',
            { password: 'Abcdefghi12', passwordConfirmation: 'Abcdefghi12' },
            'password',
            'Heslo musí mať aspoň 12 znakov.'
        ],
        [
            'a new password longer than 128 characters',
            { password: `Aa1${'a'.repeat(126)}`, passwordConfirmation: `Aa1${'a'.repeat(126)}` },
            'password',
            'Heslo môže mať najviac 128 znakov.'
        ],
        [
            'a new password with a character outside the rules',
            { password: 'Abcdefghij12?', passwordConfirmation: 'Abcdefghij12?' },
            'password',
            'Heslo môže obsahovať iba písmená a-z, A-Z, číslice a znaky !@#$%^&*'
        ],
        [
            'a new password without a lowercase letter',
            { password: 'ABCDEFGHIJ12', passwordConfirmation: 'ABCDEFGHIJ12' },
            'password',
            'Heslo musí obsahovať aspoň jedno malé písmeno.'
        ],
        [
            'a new password without an uppercase letter',
            { password: 'abcdefghij12', passwordConfirmation: 'abcdefghij12' },
            'password',
            'Heslo musí obsahovať aspoň jedno veľké písmeno.'
        ],
        [
            'a new password without a digit',
            { password: 'Abcdefghijkl', passwordConfirmation: 'Abcdefghijkl' },
            'password',
            'Heslo musí obsahovať aspoň jednu číslicu.'
        ],
        ['a confirmation that differs', { passwordConfirmation: 'Zyxwvutsrq99' }, 'passwordConfirmation', 'Heslá sa nezhodujú.']
    ])('rejects %s with a clear message', (_, change, path, message) => {
        expect(passwordChangeSchema.safeParse({ ...valid, ...change }).error?.issues).toMatchObject([{ path: [path], message }]);
    });
});

describe('emailChangeSchema', () => {
    it('accepts an email, trimmed, and any current password', () => {
        expect(emailChangeSchema.parse({ email: '  jana.nova@example.com ', currentPassword: 'anything' })).toEqual({
            email: 'jana.nova@example.com',
            currentPassword: 'anything'
        });
    });

    it.each([
        ['an email without a domain', 'jana@', 'Zadajte platnú e-mailovú adresu.'],
        ['an email with two @', 'jana@@example.com', 'Zadajte platnú e-mailovú adresu.'],
        ['an empty email', '', 'Zadajte platnú e-mailovú adresu.'],
        [
            'an email longer than 254 characters',
            `${'j'.repeat(64)}@${'e'.repeat(186)}.com`,
            'E-mailová adresa môže mať najviac 254 znakov.'
        ],
        ['a missing email', undefined, REQUIRED]
    ])('rejects %s with a clear message', (_, email, message) => {
        expect(emailChangeSchema.safeParse({ email, currentPassword: 'anything' }).error?.issues).toMatchObject([
            { path: ['email'], message }
        ]);
    });

    it.each([
        ['an empty current password', '', REQUIRED],
        ['a missing current password', undefined, REQUIRED],
        ['a current password longer than 128 characters', 'a'.repeat(129), 'Heslo môže mať najviac 128 znakov.']
    ])('rejects %s with a clear message', (_, currentPassword, message) => {
        expect(emailChangeSchema.safeParse({ email: 'jana.nova@example.com', currentPassword }).error?.issues).toMatchObject([
            { path: ['currentPassword'], message }
        ]);
    });
});

describe('usernameChangeSchema', () => {
    it('accepts 3–32 characters from a-z0-9._-', () => {
        expect(usernameChangeSchema.parse({ username: 'jana.nova_2-x' })).toEqual({ username: 'jana.nova_2-x' });
    });

    it.each([
        ['a username shorter than 3 characters', 'ja', 'Používateľské meno musí mať 3 až 32 znakov.'],
        ['a username longer than 32 characters', 'j'.repeat(33), 'Používateľské meno musí mať 3 až 32 znakov.'],
        ['a username with an uppercase letter', 'Jana', 'Používateľské meno môže obsahovať iba malé písmená a-z, číslice a znaky . _ -'],
        ['a username with a space', 'jana nova', 'Používateľské meno môže obsahovať iba malé písmená a-z, číslice a znaky . _ -'],
        ['a missing username', undefined, REQUIRED]
    ])('rejects %s with a clear message', (_, username, message) => {
        expect(usernameChangeSchema.safeParse({ username }).error?.issues).toMatchObject([{ path: ['username'], message }]);
    });
});
