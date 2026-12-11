// Validation shared by the Používatelia page (browser) and the users server functions.
import { z } from 'zod';

/** Names the User an Admin acts on. */
export const userIdSchema = z.object({ userId: z.uuid() });
