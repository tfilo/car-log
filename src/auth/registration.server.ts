import { db } from '../db.server';
import { addHours, fromDbDateTime, toDbDateTime } from '../date-time.server';
import { EmailVerificationPurpose, Role, UserState, type Prisma } from '../generated/prisma/client';
import type { Mailer } from '../mail/mailer.types';
import type { RegistrationCompleteInput, RegistrationStartInput } from './auth.schema';
import { AuthError, AuthErrorCode } from './auth.errors';
import { hashPassword } from './password.server';
import { generateToken, hashToken } from './token.server';

/** How long a verification link works. */
const VERIFICATION_TOKEN_HOURS = 24;

export type RegistrationDeps = {
    mailer: Mailer;
    registrationEnabled: boolean;
    /** Public base URL for links in emails, without a trailing slash. */
    appUrl: string;
};

/** The account Registration created. */
export type RegisteredUser = {
    id: string;
    username: string;
    email: string;
    role: Role;
    state: UserState;
};

function assertRegistrationEnabled(deps: RegistrationDeps) {
    if (!deps.registrationEnabled) {
        throw new AuthError(AuthErrorCode.REGISTRATION_DISABLED);
    }
}

/** Step 1 of Registration: emails a single-use verification link, valid for 24 hours. No User exists yet. */
export async function startRegistration(deps: RegistrationDeps, input: RegistrationStartInput, now: string): Promise<void> {
    assertRegistrationEnabled(deps);

    // The caller shows the same answer either way, so the form does not reveal which addresses have an account.
    // The email column is citext, so this match ignores letter case.
    if (await db.user.findUnique({ where: { email: input.email }, select: { id: true } })) {
        return;
    }

    const token = generateToken();
    await db.emailVerificationToken.create({
        data: {
            tokenHash: hashToken(token),
            email: input.email,
            purpose: EmailVerificationPurpose.REGISTRATION,
            expiresAt: toDbDateTime(addHours(now, VERIFICATION_TOKEN_HOURS)),
            createdAt: toDbDateTime(now)
        }
    });

    const link = `${deps.appUrl}/register/verify?token=${encodeURIComponent(token)}`;
    await deps.mailer.send({ to: input.email, template: 'registration-verification', variables: { link } });
}

/** Throws unless the token is a Registration token that is unused and not yet expired. */
async function findUsableRegistrationToken(client: Prisma.TransactionClient, token: string, now: string) {
    const stored = await client.emailVerificationToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!stored || stored.purpose !== EmailVerificationPurpose.REGISTRATION) {
        throw new AuthError(AuthErrorCode.TOKEN_INVALID);
    }
    if (stored.usedAt) {
        throw new AuthError(AuthErrorCode.TOKEN_USED);
    }
    // Wall-clock strings in one fixed format compare correctly as text.
    if (fromDbDateTime(stored.expiresAt) <= now) {
        throw new AuthError(AuthErrorCode.TOKEN_EXPIRED);
    }
    return stored;
}

/** Checks a verification link before the visitor fills in the form, without using it up. Returns the verified email. */
export async function checkRegistrationToken(deps: RegistrationDeps, token: string, now: string): Promise<{ email: string }> {
    assertRegistrationEnabled(deps);
    const stored = await findUsableRegistrationToken(db, token, now);
    return { email: stored.email };
}

/**
 * Step 2 of Registration: uses the verification token once and creates the account with the chosen username and password.
 * The first account ever becomes an Active Admin without Approval; every later one is Pending.
 * If the account cannot be created (for example, the username is taken), the token stays usable.
 */
export async function completeRegistration(deps: RegistrationDeps, input: RegistrationCompleteInput, now: string): Promise<RegisteredUser> {
    assertRegistrationEnabled(deps);
    // Hashing is slow on purpose, so it runs before the transaction opens.
    const passwordHash = await hashPassword(input.password);

    return db.$transaction(async (tx) => {
        const token = await findUsableRegistrationToken(tx, input.token, now);
        // The condition on usedAt lets only the first of two simultaneous uses of one link through.
        const claimed = await tx.emailVerificationToken.updateMany({
            where: { id: token.id, usedAt: null },
            data: { usedAt: toDbDateTime(now) }
        });
        if (claimed.count === 0) {
            throw new AuthError(AuthErrorCode.TOKEN_USED);
        }

        // Serialises account creation, so two Registrations finishing at once cannot both become the first account.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('car-log:create-user'))`;

        // username and email are citext, so these matches ignore letter case.
        if (await tx.user.findUnique({ where: { username: input.username }, select: { id: true } })) {
            throw new AuthError(AuthErrorCode.USERNAME_TAKEN);
        }
        if (await tx.user.findUnique({ where: { email: token.email }, select: { id: true } })) {
            throw new AuthError(AuthErrorCode.EMAIL_TAKEN);
        }
        const isFirstAccount = (await tx.user.count()) === 0;

        return tx.user.create({
            data: {
                username: input.username,
                email: token.email,
                passwordHash,
                role: isFirstAccount ? Role.ADMIN : Role.USER,
                state: isFirstAccount ? UserState.ACTIVE : UserState.PENDING,
                createdAt: toDbDateTime(now),
                updatedAt: toDbDateTime(now)
            },
            select: { id: true, username: true, email: true, role: true, state: true }
        });
    });
}
