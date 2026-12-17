// Validation shared by the Profile page (browser) and the profile server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { emailSchema, passwordSchema, usernameSchema } from '../auth/auth.schema';
import { translated } from '../validation';

/**
 * The User's current password, which proves that whoever changes the password or the email is the User, not someone
 * using a session left open. Checked only against the stored hash, not against the password rules.
 */
const currentPasswordSchema = z
    .string({ error: translated('validation.required') })
    .min(1, { error: translated('validation.required') })
    .max(128, { error: translated('validation.password.tooLong') });

/** A new password that follows the password rules, typed twice, and the current one. */
export const passwordChangeSchema = z
    .object({
        currentPassword: currentPasswordSchema,
        password: passwordSchema,
        passwordConfirmation: z.string({ error: translated('validation.required') })
    })
    .refine((value) => value.password === value.passwordConfirmation, {
        error: translated('validation.password.mismatch'),
        path: ['passwordConfirmation']
    });

/** The new email, which takes effect once its verification link is used, and the current password. */
export const emailChangeSchema = z.object({ email: emailSchema, currentPassword: currentPasswordSchema });

/** The new username. */
export const usernameChangeSchema = z.object({ username: usernameSchema });

export type PasswordChangeInput = z.infer<typeof passwordChangeSchema>;
export type EmailChangeInput = z.infer<typeof emailChangeSchema>;
export type UsernameChangeInput = z.infer<typeof usernameChangeSchema>;
