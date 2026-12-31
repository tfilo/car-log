import { describe, expect, it } from 'vitest';
import { i18n } from '../i18n';

describe('how long a link works, in the page texts that say it was sent', () => {
    describe.each(['auth.register.emailSent', 'auth.forgotPassword.sent', 'profile.email.sent'])('%s', (key) => {
        it.each([
            [1, '1 hodinu'],
            [3, '3 hodiny'],
            [5, '5 hodín'],
            [24, '24 hodín']
        ])('is stated in correct Slovak for %i hours', (validHours, text) => {
            expect(i18n.t(key, { email: 'jana@example.com', validHours })).toContain(`Odkaz platí ${text} a dá sa použiť iba raz.`);
        });
    });
});
