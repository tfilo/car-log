import { describe, expect, it } from 'vitest';
import { createInMemoryMailer } from '../../test/in-memory-mailer';
import type { Email } from '../mail/mailer.types';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { AuthErrorCode } from './auth.errors';
import { checkRegistrationToken, completeRegistration, startRegistration, type RegistrationDeps } from './registration.server';
import { Role, UserState } from '../generated/prisma/client';

const NOW = '2026-12-08T10:00:00';
const APP_URL = 'https://car-log.example.com';

async function createUser(username: string, email: string) {
    await db.user.create({
        data: { username, email, passwordHash: 'not-a-real-hash', createdAt: toDbDateTime(NOW), updatedAt: toDbDateTime(NOW) }
    });
}

const PASSWORD = 'Abcdefghij12';

/** The verification link in an email, failing the test if the email is any other kind. */
function verificationLink(email: Email | undefined): string {
    if (email?.template !== 'registration-verification') {
        throw new Error(`Expected a verification email, got ${JSON.stringify(email)}`);
    }
    return email.variables.link;
}

/** Starts Registration for `email` and returns the token from the emailed link. */
async function registrationToken(deps: RegistrationDeps & { mailer: ReturnType<typeof createInMemoryMailer> }, email: string, now = NOW) {
    await startRegistration(deps, { email }, now);
    return new URL(verificationLink(deps.mailer.sent.at(-1))).searchParams.get('token')!;
}

function complete(deps: RegistrationDeps, token: string, username: string, now = NOW) {
    return completeRegistration(deps, { token, username, password: PASSWORD, passwordConfirmation: PASSWORD }, now);
}

function setup({ registrationEnabled = true } = {}) {
    const mailer = createInMemoryMailer();
    return { mailer, deps: { mailer, registrationEnabled, appUrl: APP_URL } };
}

describe('startRegistration', () => {
    it('emails a verification link to the address', async () => {
        const { mailer, deps } = setup();

        await startRegistration(deps, { email: 'jana@example.com' }, NOW);

        expect(mailer.sent).toHaveLength(1);
        expect(mailer.sent[0]).toMatchObject({ to: 'jana@example.com', template: 'registration-verification' });
        expect(verificationLink(mailer.sent[0])).toMatch(/^https:\/\/car-log\.example\.com\/register\/verify\?token=[A-Za-z0-9_-]{43}$/);
    });

    it('stores only a hash of the token, and creates no User before verification', async () => {
        const { mailer, deps } = setup();

        await startRegistration(deps, { email: 'jana@example.com' }, NOW);

        const token = new URL(verificationLink(mailer.sent[0])).searchParams.get('token')!;
        const [stored] = await db.emailVerificationToken.findMany();
        expect(stored.tokenHash).not.toContain(token);
        expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
        expect(await db.user.count()).toBe(0);
    });

    it('is refused while Registration is disabled, and sends nothing', async () => {
        const { mailer, deps } = setup({ registrationEnabled: false });

        await expect(startRegistration(deps, { email: 'jana@example.com' }, NOW)).rejects.toMatchObject({
            code: AuthErrorCode.REGISTRATION_DISABLED
        });
        expect(mailer.sent).toEqual([]);
    });

    // Doing the same work either way (an email per request) keeps the form, and its response time,
    // from revealing who is registered, and tells the real owner someone tried.
    it('emails the owner a login link instead of a verification link when the address has an account, ignoring letter case', async () => {
        await createUser('jana', 'jana@example.com');
        const { mailer, deps } = setup();

        await startRegistration(deps, { email: 'Jana@Example.COM' }, NOW);

        expect(mailer.sent).toEqual([
            { to: 'Jana@Example.COM', template: 'registration-account-exists', variables: { loginLink: `${APP_URL}/login` } }
        ]);
        expect(await db.emailVerificationToken.count()).toBe(0);
    });
});

describe('completeRegistration', () => {
    it('makes the first account ever an Active Admin, without Approval', async () => {
        const { deps } = setup();
        const token = await registrationToken(deps, 'jana@example.com');

        const user = await complete(deps, token, 'jana');

        expect(user).toMatchObject({ username: 'jana', email: 'jana@example.com', role: Role.ADMIN, state: UserState.ACTIVE });
    });

    it('makes every later account a Pending User', async () => {
        const { deps } = setup();
        await complete(deps, await registrationToken(deps, 'jana@example.com'), 'jana');

        const user = await complete(deps, await registrationToken(deps, 'peter@example.com'), 'peter');

        expect(user).toMatchObject({ role: Role.USER, state: UserState.PENDING });
    });

    it('stores the password only as an argon2id hash', async () => {
        const { deps } = setup();

        await complete(deps, await registrationToken(deps, 'jana@example.com'), 'jana');

        const { passwordHash } = await db.user.findUniqueOrThrow({ where: { username: 'jana' } });
        expect(passwordHash).toMatch(/^\$argon2id\$v=19\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
        expect(passwordHash).not.toContain(PASSWORD);
    });

    it('accepts a link once only', async () => {
        const { deps } = setup();
        const token = await registrationToken(deps, 'jana@example.com');
        await complete(deps, token, 'jana');

        await expect(complete(deps, token, 'jana2')).rejects.toMatchObject({ code: AuthErrorCode.TOKEN_USED });
        await expect(checkRegistrationToken(deps, token, NOW)).rejects.toMatchObject({ code: AuthErrorCode.TOKEN_USED });
    });

    it('accepts a link until 24 hours after it was sent, and not from then on', async () => {
        const { deps } = setup();
        const token = await registrationToken(deps, 'jana@example.com', '2026-12-08T10:00:00');

        await expect(checkRegistrationToken(deps, token, '2026-12-09T09:59:59')).resolves.toEqual({ email: 'jana@example.com' });
        await expect(checkRegistrationToken(deps, token, '2026-12-09T10:00:00')).rejects.toMatchObject({
            code: AuthErrorCode.TOKEN_EXPIRED
        });
        await expect(complete(deps, token, 'jana', '2026-12-09T10:00:00')).rejects.toMatchObject({ code: AuthErrorCode.TOKEN_EXPIRED });
        await expect(complete(deps, token, 'jana', '2026-12-09T09:59:59')).resolves.toMatchObject({ username: 'jana' });
    });

    it('rejects a token it never sent', async () => {
        const { deps } = setup();

        await expect(complete(deps, 'not-a-token', 'jana')).rejects.toMatchObject({ code: AuthErrorCode.TOKEN_INVALID });
        expect(await db.user.count()).toBe(0);
    });

    it('rejects a taken username and keeps the link usable for another try', async () => {
        const { deps } = setup();
        await createUser('jana', 'jana@example.com');
        const token = await registrationToken(deps, 'peter@example.com');

        await expect(complete(deps, token, 'jana')).rejects.toMatchObject({ code: AuthErrorCode.USERNAME_TAKEN });
        await expect(complete(deps, token, 'peter')).resolves.toMatchObject({ username: 'peter' });
    });

    it('rejects an email that got an account after the link was sent, ignoring letter case', async () => {
        const { deps } = setup();
        const token = await registrationToken(deps, 'Jana@Example.com');
        await complete(deps, await registrationToken(deps, 'jana@example.com'), 'jana');

        await expect(complete(deps, token, 'jana2')).rejects.toMatchObject({ code: AuthErrorCode.EMAIL_TAKEN });
    });

    it('is refused while Registration is disabled, even with a valid link', async () => {
        const { deps } = setup();
        const token = await registrationToken(deps, 'jana@example.com');
        const disabled = { ...deps, registrationEnabled: false };

        await expect(checkRegistrationToken(disabled, token, NOW)).rejects.toMatchObject({ code: AuthErrorCode.REGISTRATION_DISABLED });
        await expect(complete(disabled, token, 'jana')).rejects.toMatchObject({ code: AuthErrorCode.REGISTRATION_DISABLED });
        expect(await db.user.count()).toBe(0);
    });
});
