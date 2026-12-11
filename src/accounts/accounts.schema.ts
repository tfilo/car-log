// Validation shared by the Používatelia page (browser) and the accounts server functions.
import { z } from 'zod';

/** Names the account an Admin acts on. */
export const userIdSchema = z.object({ userId: z.uuid() });

export type UserIdInput = z.infer<typeof userIdSchema>;
