import type { Role } from '../generated/prisma/enums';

/** The logged-in User, as the browser and the server functions see them. */
export type SessionUser = {
    id: string;
    username: string;
    email: string;
    role: Role;
};
