// Validation shared by the auth forms (browser) and the auth server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { i18n } from '../i18n';

const message = (key: string) => () => i18n.t(key);

/** An email address, trimmed of surrounding spaces. Uniqueness ignores letter case (citext). */
export const emailSchema = z
    .string()
    .trim()
    .pipe(z.email({ error: message('validation.email.invalid') }).max(254, { error: message('validation.email.tooLong') }));

/** 3–32 characters from `a-z0-9._-`. */
export const usernameSchema = z
    .string()
    .min(3, { error: message('validation.username.length') })
    .max(32, { error: message('validation.username.length') })
    .regex(/^[a-z0-9._-]*$/, { error: message('validation.username.characters') });

/** 12–128 characters from `a-zA-Z0-9!@#$%^&*`, with at least one lowercase letter, one uppercase letter and one digit. */
export const passwordSchema = z
    .string()
    .min(12, { error: message('validation.password.tooShort') })
    .max(128, { error: message('validation.password.tooLong') })
    .regex(/^[a-zA-Z0-9!@#$%^&*]*$/, { error: message('validation.password.characters') })
    .regex(/[a-z]/, { error: message('validation.password.lowercase') })
    .regex(/[A-Z]/, { error: message('validation.password.uppercase') })
    .regex(/[0-9]/, { error: message('validation.password.digit') });

/** Step 1 of Registration: the email to verify. */
export const registrationStartSchema = z.object({ email: emailSchema });

/** The token from the verification link. */
export const registrationTokenSchema = z.object({ token: z.string().min(1).max(200) });

/** Step 2 of Registration, after the email is verified. */
export const registrationCompleteSchema = registrationTokenSchema
    .extend({
        username: usernameSchema,
        password: passwordSchema,
        passwordConfirmation: z.string()
    })
    .refine((value) => value.password === value.passwordConfirmation, {
        error: message('validation.password.mismatch'),
        path: ['passwordConfirmation']
    });

/** Login with a username or an email. The password is not checked against the rules, only against the stored hash. */
export const loginSchema = z.object({
    identifier: z
        .string()
        .trim()
        .min(1, { error: message('validation.required') })
        .max(254),
    password: z
        .string()
        .min(1, { error: message('validation.required') })
        .max(128)
});

export type RegistrationStartInput = z.infer<typeof registrationStartSchema>;
export type RegistrationCompleteInput = z.infer<typeof registrationCompleteSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
