import { expect, it } from 'vitest';
import { i18n } from '../i18n';
import { usersErrorKey } from './users-error-key';
import { UsersErrorCode } from './users.errors';

it.each([
    [UsersErrorCode.LAST_ADMIN, 'Aplikácia musí mať aspoň jedného aktívneho správcu. Najprv nastavte za správcu niekoho iného.'],
    [UsersErrorCode.USERNAME_TAKEN, 'Toto používateľské meno už niekto používa.'],
    [UsersErrorCode.USERNAME_MISMATCH, 'Zadané meno sa nezhoduje s používateľským menom.']
])('usersErrorKey names the message of %s', (code, message) => {
    expect(i18n.t(usersErrorKey(code))).toBe(message);
});
