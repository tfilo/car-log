// Validation shared by the Profile page (browser) and the profile server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { emailSchema, passwordSchema, translated, usernameSchema } from '../auth/auth.schema';

/** A new password that follows the password rules, typed twice, and the current one that proves who is changing it. */
export const passwordChangeSchema = z
    .object({
        currentPassword: z
            .string({ error: translated('validation.required') })
            .min(1, { error: translated('validation.required') })
            .max(128, { error: translated('validation.password.tooLong') }),
        password: passwordSchema,
        passwordConfirmation: z.string({ error: translated('validation.required') })
    })
    .refine((value) => value.password === value.passwordConfirmation, {
        error: translated('validation.password.mismatch'),
        path: ['passwordConfirmation']
    });

/** The new email, which takes effect once its verification link is used. */
export const emailChangeSchema = z.object({ email: emailSchema });

/** The new username. */
export const usernameChangeSchema = z.object({ username: usernameSchema });

export type PasswordChangeInput = z.infer<typeof passwordChangeSchema>;
export type EmailChangeInput = z.infer<typeof emailChangeSchema>;
export type UsernameChangeInput = z.infer<typeof usernameChangeSchema>;
