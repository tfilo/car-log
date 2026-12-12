// Validation shared by the Používatelia page (browser) and the users server functions.
import { z } from 'zod';
import { emailSchema, usernameSchema } from '../auth/auth.schema';
import { Role } from '../generated/prisma/enums';
import { i18n } from '../i18n';

/** Names the User an Admin acts on. */
export const userIdSchema = z.object({ userId: z.uuid() });

const roleSchema = z.enum(Role);

/** A User an Admin creates. They set their own password from the emailed link. */
export const createUserSchema = z.object({ email: emailSchema, username: usernameSchema, role: roleSchema });

/** A new Role for a User. */
export const userRoleSchema = userIdSchema.extend({ role: roleSchema });

/** A permanent delete, confirmed by typing the User's username. It is compared exactly, so it is not trimmed. */
export const deleteUserSchema = userIdSchema.extend({
    username: z
        .string()
        .min(1, { error: () => i18n.t('validation.required') })
        .max(32)
});

/** What an Admin enters to create a User. */
export type CreateUserInput = z.infer<typeof createUserSchema>;
