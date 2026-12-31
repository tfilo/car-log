// Validation shared by the Používatelia page (browser) and the users server functions.
// Messages are looked up when a value is validated, so they always follow the current language.
import { z } from 'zod';
import { emailSchema, usernameSchema } from '../auth/auth.schema';
import { Role } from '../generated/prisma/enums';
import { translated } from '../validation';

/** Names the User an Admin acts on. */
export const userIdSchema = z.object({ userId: z.uuid({ error: translated('validation.userId.invalid') }) });

const roleSchema = z.enum(Role, { error: translated('validation.role.invalid') });

/** A User an Admin creates. They set their own password from the emailed link. */
export const createUserSchema = z.object({ email: emailSchema, username: usernameSchema, role: roleSchema });

/** A new Role for a User. */
export const userRoleSchema = userIdSchema.extend({ role: roleSchema });

/** A permanent delete, confirmed by typing the User's username. It is compared exactly, so it is not trimmed. */
export const deleteUserSchema = userIdSchema.extend({
    username: z
        .string({ error: translated('validation.required') })
        .min(1, { error: translated('validation.required') })
        .max(32, { error: translated('validation.username.tooLong') })
});

/** Whether what the Admin typed confirms the delete of the User with this username: only exactly that username does. */
export function confirmsUsername(typed: string, username: string): boolean {
    return typed === username;
}

/** What an Admin enters to create a User. */
export type CreateUserInput = z.infer<typeof createUserSchema>;
