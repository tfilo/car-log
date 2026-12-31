// Validation shared by the auth forms (browser) and the auth server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { translated } from '../validation';

/** The message for a whole input that is missing or not an object. Only a forged request sends one. */
const inputError = { error: translated('validation.input.invalid') };

/** An email address, trimmed of surrounding spaces. Uniqueness ignores letter case (citext). */
export const emailSchema = z
    .string({ error: translated('validation.required') })
    .trim()
    .pipe(z.email({ error: translated('validation.email.invalid') }).max(254, { error: translated('validation.email.tooLong') }));

/** 3–32 characters from `a-z0-9._-`. */
export const usernameSchema = z
    .string({ error: translated('validation.required') })
    .min(3, { error: translated('validation.username.length') })
    .max(32, { error: translated('validation.username.length') })
    .regex(/^[a-z0-9._-]*$/, { error: translated('validation.username.characters') });

/** 12–128 characters from `a-zA-Z0-9!@#$%^&*`, with at least one lowercase letter, one uppercase letter and one digit. */
export const passwordSchema = z
    .string({ error: translated('validation.required') })
    .min(12, { error: translated('validation.password.tooShort') })
    .max(128, { error: translated('validation.password.tooLong') })
    .regex(/^[a-zA-Z0-9!@#$%^&*]*$/, { error: translated('validation.password.characters') })
    .regex(/[a-z]/, { error: translated('validation.password.lowercase') })
    .regex(/[A-Z]/, { error: translated('validation.password.uppercase') })
    .regex(/[0-9]/, { error: translated('validation.password.digit') });

/** Step 1 of Registration: the email to verify. */
export const registrationStartSchema = z.object({ email: emailSchema }, inputError);

const tokenError = { error: translated('validation.token.invalid') };

/** The token from an emailed link: a verification link or a password reset link. */
export const linkTokenSchema = z.object({ token: z.string(tokenError).min(1, tokenError).max(200, tokenError) }, inputError);

/** A new password that follows the password rules, typed twice. */
const newPasswordShape = { password: passwordSchema, passwordConfirmation: z.string({ error: translated('validation.required') }) };

/** Adds the check that the password was typed the same way twice. */
const withMatchingPasswords = <T extends z.ZodType<{ password: string; passwordConfirmation: string }>>(schema: T) =>
    schema.refine((value) => value.password === value.passwordConfirmation, {
        error: translated('validation.password.mismatch'),
        path: ['passwordConfirmation']
    });

/** Step 2 of Registration, after the email is verified. */
export const registrationCompleteSchema = withMatchingPasswords(linkTokenSchema.extend({ username: usernameSchema, ...newPasswordShape }));

/** A username or an email, as typed on the login and "Zabudnuté heslo" forms. */
const identifierSchema = z
    .string({ error: translated('validation.required') })
    .trim()
    .min(1, { error: translated('validation.required') })
    .max(254, { error: translated('validation.identifier.tooLong') });

/** "Zabudnuté heslo": the username or email of the User who wants a reset link. */
export const passwordResetRequestSchema = z.object({ identifier: identifierSchema }, inputError);

/** Setting a new password from a reset link. */
export const passwordResetSchema = withMatchingPasswords(linkTokenSchema.extend(newPasswordShape));

/** Login with a username or an email. The password is not checked against the rules, only against the stored hash. */
export const loginSchema = z.object(
    {
        identifier: identifierSchema,
        password: z
            .string({ error: translated('validation.required') })
            .min(1, { error: translated('validation.required') })
            .max(128, { error: translated('validation.password.tooLong') })
    },
    inputError
);

export type RegistrationStartInput = z.infer<typeof registrationStartSchema>;
export type RegistrationCompleteInput = z.infer<typeof registrationCompleteSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type PasswordResetRequestInput = z.infer<typeof passwordResetRequestSchema>;
export type PasswordResetInput = z.infer<typeof passwordResetSchema>;
