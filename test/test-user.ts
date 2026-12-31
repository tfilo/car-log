import type { SessionUser } from '../src/auth/auth.types';
import { hashPassword } from '../src/auth/password.server';
import { sessionUserSelect } from '../src/auth/session.server';
import { getEnv } from '../src/config/env.server';
import { toDbDateTime } from '../src/date-time.server';
import { db } from '../src/db.server';
import { Role, UserState } from '../src/generated/prisma/client';

type TestUserPassword =
    /** A real password, hashed with the app's own hashing, so the User can log in with it. Slow: give it only when needed. */
    | { password?: string; neverSetPassword?: false }
    /** The User has never set a password, as one an Admin created: the password-set time stays empty. */
    | { password?: never; neverSetPassword: true };

export type TestUserOverrides = TestUserPassword & {
    role?: Role;
    state?: UserState;
    /** `<username>@example.com` unless given. */
    email?: string;
    /** When the User was created: also when they were last updated and set their password. `now` unless given. */
    createdAt?: string;
};

/**
 * Creates a User straight in the database: by default an Active User with the Role User, a placeholder password hash
 * and every time set to `now`, the test's own current time (a wall-clock string, ADR 0001).
 */
export async function createTestUser(username: string, now: string, overrides: TestUserOverrides = {}): Promise<SessionUser> {
    const createdAt = toDbDateTime(overrides.createdAt ?? now);
    return db.user.create({
        data: {
            username,
            email: overrides.email ?? `${username}@example.com`,
            passwordHash: overrides.password === undefined ? 'not-a-real-hash' : await hashPassword(overrides.password),
            passwordSetAt: overrides.neverSetPassword ? null : createdAt,
            role: overrides.role ?? Role.USER,
            state: overrides.state ?? UserState.ACTIVE,
            createdAt,
            updatedAt: createdAt
        },
        select: sessionUserSelect
    });
}

/** Argon2 parameters no test configures: a hash made with them is one from before the parameters were changed. */
const FORMER_PARAMETERS = { memory: 1024, passes: 1, parallelism: 2 };

/** Creates a User whose password was hashed before the Argon2 parameters were changed to the ones configured now. */
export async function createTestUserWithFormerHash(
    username: string,
    now: string,
    overrides: TestUserOverrides & { password: string }
): Promise<SessionUser> {
    const { passwordHashing } = getEnv();
    const configured = { ...passwordHashing };
    Object.assign(passwordHashing, FORMER_PARAMETERS);
    try {
        return await createTestUser(username, now, overrides);
    } finally {
        Object.assign(passwordHashing, configured);
    }
}
