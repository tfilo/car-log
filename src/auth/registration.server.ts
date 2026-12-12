import { db } from '../db.server';
import { addHours, toDbDateTime } from '../date-time.server';
import { EmailVerificationPurpose, Role, UserState, type Prisma } from '../generated/prisma/client';
import type { Mailer } from '../mail/mailer.types';
import type { RegistrationCompleteInput, RegistrationStartInput } from './auth.schema';
import { AuthError, AuthErrorCode } from './auth.errors';
import type { SessionUser } from './auth.types';
import { assertLinkTokenUsable, createLinkToken, type LinkTokenErrors } from './link-token.server';
import { hashPassword } from './password.server';
import { sessionUserSelect } from './session.server';
import { hashToken } from './token.server';

/** How long a verification link works. */
const VERIFICATION_TOKEN_HOURS = 24;

const REGISTRATION_TOKEN_ERRORS: LinkTokenErrors = {
    invalid: AuthErrorCode.TOKEN_INVALID,
    used: AuthErrorCode.TOKEN_USED,
    expired: AuthErrorCode.TOKEN_EXPIRED
};

export type RegistrationDeps = {
    mailer: Mailer;
    registrationEnabled: boolean;
    /** Public base URL for links in emails, without a trailing slash. */
    appUrl: string;
};

/** The User that Registration created. */
export type RegisteredUser = SessionUser & { state: UserState };

function assertRegistrationEnabled(deps: RegistrationDeps) {
    if (!deps.registrationEnabled) {
        throw new AuthError(AuthErrorCode.REGISTRATION_DISABLED);
    }
}

/** Step 1 of Registration: emails a single-use verification link, valid for 24 hours. No User exists yet. */
export async function startRegistration(deps: RegistrationDeps, input: RegistrationStartInput, now: string): Promise<void> {
    assertRegistrationEnabled(deps);

    // An address that already belongs to a User gets a login link instead. Sending an email either way keeps the answer
    // and its timing the same, so the form does not reveal which addresses belong to a User.
    // The email column is citext, so this match ignores letter case.
    if (await db.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
        await deps.mailer.send({
            to: input.email,
            template: 'registration-user-exists',
            variables: { loginLink: `${deps.appUrl}/login` }
        });
        return;
    }

    const { tokenHash, link } = createLinkToken(deps.appUrl, '/register/verify');
    await db.emailVerificationToken.create({
        data: {
            tokenHash,
            email: input.email,
            purpose: EmailVerificationPurpose.REGISTRATION,
            expiresAt: toDbDateTime(addHours(now, VERIFICATION_TOKEN_HOURS)),
            createdAt: toDbDateTime(now)
        }
    });

    await deps.mailer.send({ to: input.email, template: 'registration-verification', variables: { link } });
}

/** Throws unless the token is a Registration token that is unused and not yet expired. */
async function findUsableRegistrationToken(client: Prisma.TransactionClient, token: string, now: string) {
    const stored = await client.emailVerificationToken.findUnique({ where: { tokenHash: hashToken(token) } });
    return assertLinkTokenUsable(stored?.purpose === EmailVerificationPurpose.REGISTRATION ? stored : null, now, REGISTRATION_TOKEN_ERRORS);
}

/** Checks a verification link before the visitor fills in the form, without using it up. Returns the verified email. */
export async function checkRegistrationToken(deps: RegistrationDeps, token: string, now: string): Promise<{ email: string }> {
    assertRegistrationEnabled(deps);
    const stored = await findUsableRegistrationToken(db, token, now);
    return { email: stored.email };
}

/**
 * Serialises User creation, held until the transaction ends: two Registrations finishing at once cannot both become the
 * first User, and a Registration and an Admin creating a User cannot both take one username or email.
 */
export async function lockUserCreation(tx: Prisma.TransactionClient): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('car-log:create-user'))`;
}

/**
 * Step 2 of Registration: uses the verification token once and creates the User with the chosen username and password.
 * The first User ever becomes an Active Admin without Approval; every later one is Pending, and every Active Admin
 * is emailed about it.
 * If the User cannot be created (for example, the username is taken), the token stays usable.
 */
export async function completeRegistration(deps: RegistrationDeps, input: RegistrationCompleteInput, now: string): Promise<RegisteredUser> {
    assertRegistrationEnabled(deps);
    // A made-up or used link is refused before the deliberately slow hashing, so it costs the server nothing.
    await findUsableRegistrationToken(db, input.token, now);
    // Hashing runs before the transaction opens, so the transaction stays short; the link is checked again inside it.
    const passwordHash = await hashPassword(input.password);

    const user = await db.$transaction(async (tx) => {
        const token = await findUsableRegistrationToken(tx, input.token, now);
        // The condition on usedAt lets only the first of two simultaneous uses of one link through.
        const claimed = await tx.emailVerificationToken.updateMany({
            where: { id: token.id, usedAt: null },
            data: { usedAt: toDbDateTime(now) }
        });
        if (claimed.count === 0) {
            throw new AuthError(AuthErrorCode.TOKEN_USED);
        }

        await lockUserCreation(tx);

        // username and email are citext, so these matches ignore letter case.
        if (await tx.user.findUnique({ where: { username: input.username }, select: { id: true } })) {
            throw new AuthError(AuthErrorCode.USERNAME_TAKEN);
        }
        if (await tx.user.findUnique({ where: { email: token.email }, select: { id: true } })) {
            throw new AuthError(AuthErrorCode.EMAIL_TAKEN);
        }
        const isFirstUser = (await tx.user.count()) === 0;

        return tx.user.create({
            data: {
                username: input.username,
                email: token.email,
                passwordHash,
                passwordSetAt: toDbDateTime(now),
                role: isFirstUser ? Role.ADMIN : Role.USER,
                state: isFirstUser ? UserState.ACTIVE : UserState.PENDING,
                createdAt: toDbDateTime(now),
                updatedAt: toDbDateTime(now)
            },
            select: { ...sessionUserSelect, state: true }
        });
    });

    // Sent after the User is committed, so no Admin hears about a User that then fails to be created.
    if (user.state === UserState.PENDING) {
        await notifyAdminsOfPendingUser(deps, user);
    }
    return user;
}

/**
 * Emails every Active Admin that a new User waits for Approval. A notice that cannot be sent is logged, not thrown:
 * the User exists and the link is used up, so the person must still be told they are registered. Admins see it on Používatelia.
 */
async function notifyAdminsOfPendingUser(deps: RegistrationDeps, user: RegisteredUser) {
    const admins = await db.user.findMany({ where: { role: Role.ADMIN, state: UserState.ACTIVE }, select: { email: true } });
    const results = await Promise.allSettled(
        admins.map((admin) =>
            deps.mailer.send({
                to: admin.email,
                template: 'user-pending',
                variables: { username: user.username, email: user.email, usersLink: `${deps.appUrl}/users` }
            })
        )
    );
    for (const result of results) {
        if (result.status === 'rejected') {
            console.error('Could not email an Admin about a Pending User', result.reason);
        }
    }
}
