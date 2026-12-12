import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryMailer } from '../../test/in-memory-mailer';
import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Role, UserState } from '../generated/prisma/client';
import type { Email, Mailer } from '../mail/mailer.types';
import { UsersErrorCode } from './users.errors';
import {
    approveUser,
    changeUserRole,
    createUser as createUserAsAdmin,
    deleteUser,
    disableUser,
    enableUser,
    listUsers,
    rejectUser
} from './users.server';
import { checkPasswordResetToken, resetPassword } from '../auth/password-reset.server';
import { login, resolveSession } from '../auth/session.server';
import { hashPassword } from '../auth/password.server';
import { AuthErrorCode } from '../auth/auth.errors';

const NOW = '2026-12-08T10:00:00';

afterEach(() => {
    vi.restoreAllMocks();
});

async function createUser(
    username: string,
    { role = Role.USER as Role, state = UserState.ACTIVE as UserState, createdAt = NOW, hasPassword = true } = {}
) {
    return db.user.create({
        data: {
            username,
            email: `${username}@example.com`,
            passwordHash: 'not-a-real-hash',
            passwordSetAt: hasPassword ? toDbDateTime(createdAt) : null,
            role,
            state,
            createdAt: toDbDateTime(createdAt),
            updatedAt: toDbDateTime(createdAt)
        },
        select: { id: true, username: true, email: true, role: true }
    });
}

function createAdmin(username = 'jana'): Promise<SessionUser> {
    return createUser(username, { role: Role.ADMIN });
}

const APP_URL = 'https://car-log.example.com';
const LATER = '2026-12-09T08:30:00';

function setup() {
    const mailer = createInMemoryMailer();
    return { mailer, deps: { mailer, appUrl: APP_URL } };
}

/** A mailer whose mail server is down. */
const failingMailer = { send: () => Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:1025')) };

/** Keeps the console quiet while a failed email is logged, and lets the test check that it was. */
function captureErrorLog() {
    return vi.spyOn(console, 'error').mockImplementation(() => undefined);
}

/** A mailer that records, as it sends, what the database holds for the person it emails. */
function createObservingMailer() {
    const seen: ({ state: UserState } | null)[] = [];
    const mailer: Mailer = {
        send: async (email) => {
            seen.push(await db.user.findUnique({ where: { email: email.to }, select: { state: true } }));
        }
    };
    return { seen, mailer };
}

function stateOf(username: string) {
    return db.user.findUnique({ where: { username }, select: { state: true, updatedAt: true } });
}

describe('listUsers', () => {
    it('lists Pending Users first, longest waiting first, then everyone else by username, each with their state and Role', async () => {
        const admin = await createAdmin('jana');
        await createUser('zuzana', { state: UserState.PENDING, createdAt: '2026-12-04T09:00:00' });
        await createUser('adam', { state: UserState.DISABLED });
        await createUser('boris', { state: UserState.PENDING, createdAt: '2026-12-05T09:00:00' });
        await createUser('cyril');

        const users = await listUsers(admin);

        expect(users.map(({ username, email, state, role }) => ({ username, email, state, role }))).toEqual([
            { username: 'zuzana', email: 'zuzana@example.com', state: UserState.PENDING, role: Role.USER },
            { username: 'boris', email: 'boris@example.com', state: UserState.PENDING, role: Role.USER },
            { username: 'adam', email: 'adam@example.com', state: UserState.DISABLED, role: Role.USER },
            { username: 'cyril', email: 'cyril@example.com', state: UserState.ACTIVE, role: Role.USER },
            { username: 'jana', email: 'jana@example.com', state: UserState.ACTIVE, role: Role.ADMIN }
        ]);
    });

    it('is refused to a User who is not an Admin', async () => {
        const user = await createUser('peter');

        await expect(listUsers(user)).rejects.toMatchObject({ code: UsersErrorCode.FORBIDDEN });
    });
});

describe('approveUser', () => {
    it('makes a Pending User Active, emails them that they were approved and reports them notified', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();

        const outcome = await approveUser(deps, admin, peter.id, LATER);

        expect(outcome).toEqual({ notified: true, username: 'peter', email: 'peter@example.com' });
        expect(await stateOf('peter')).toEqual({ state: UserState.ACTIVE, updatedAt: toDbDateTime(LATER) });
        expect(mailer.sent).toEqual([
            { to: 'peter@example.com', template: 'user-approved', variables: { username: 'peter', loginLink: `${APP_URL}/login` } }
        ]);
    });

    // The email must describe a decision that is really saved.
    it('sends the email only after the User is saved as Active', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { seen, mailer } = createObservingMailer();

        await approveUser({ mailer, appUrl: APP_URL }, admin, peter.id, LATER);

        expect(seen).toEqual([{ state: UserState.ACTIVE }]);
    });

    // The decision stands; the Admin is told the person was not notified, so they can tell them another way.
    it('keeps the User Active when the email cannot be sent, logs the failure and reports them not notified', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const errorLog = captureErrorLog();

        const outcome = await approveUser({ mailer: failingMailer, appUrl: APP_URL }, admin, peter.id, LATER);

        expect(outcome).toEqual({ notified: false, username: 'peter', email: 'peter@example.com' });
        expect(await stateOf('peter')).toEqual({ state: UserState.ACTIVE, updatedAt: toDbDateTime(LATER) });
        expect(errorLog).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ message: expect.stringContaining('ECONNREFUSED') })
        );
    });

    it.each([UserState.ACTIVE, UserState.DISABLED])('refuses a User who is %s, and changes and sends nothing', async (state) => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state });
        const { mailer, deps } = setup();

        await expect(approveUser(deps, admin, peter.id, LATER)).rejects.toMatchObject({ code: UsersErrorCode.INVALID_USER_STATE });

        expect(await stateOf('peter')).toEqual({ state, updatedAt: toDbDateTime(NOW) });
        expect(mailer.sent).toEqual([]);
    });

    it('refuses a User who does not exist', async () => {
        const admin = await createAdmin();
        const { mailer, deps } = setup();

        await expect(approveUser(deps, admin, '0193a5e2-7c1d-7000-8000-000000000000', LATER)).rejects.toMatchObject({
            code: UsersErrorCode.USER_NOT_FOUND
        });
        expect(mailer.sent).toEqual([]);
    });

    it('is refused to a User who is not an Admin, and changes and sends nothing', async () => {
        const fero = await createUser('fero');
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();

        await expect(approveUser(deps, fero, peter.id, LATER)).rejects.toMatchObject({ code: UsersErrorCode.FORBIDDEN });

        expect(await stateOf('peter')).toMatchObject({ state: UserState.PENDING });
        expect(mailer.sent).toEqual([]);
    });
});

describe('rejectUser', () => {
    it('deletes a Pending User, emails them that they were rejected and reports them notified', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();

        const outcome = await rejectUser(deps, admin, peter.id);

        expect(outcome).toEqual({ notified: true, username: 'peter', email: 'peter@example.com' });
        expect(await stateOf('peter')).toBeNull();
        expect(mailer.sent).toEqual([{ to: 'peter@example.com', template: 'user-rejected', variables: { username: 'peter' } }]);
    });

    // The email must describe a decision that is really saved.
    it('sends the email only after the User is deleted', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { seen, mailer } = createObservingMailer();

        await rejectUser({ mailer, appUrl: APP_URL }, admin, peter.id);

        expect(seen).toEqual([null]);
    });

    // The decision stands; the Admin is told the person was not notified, so they can tell them another way.
    it('keeps the User deleted when the email cannot be sent, logs the failure and reports them not notified', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const errorLog = captureErrorLog();

        const outcome = await rejectUser({ mailer: failingMailer, appUrl: APP_URL }, admin, peter.id);

        expect(outcome).toEqual({ notified: false, username: 'peter', email: 'peter@example.com' });
        expect(await stateOf('peter')).toBeNull();
        expect(errorLog).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ message: expect.stringContaining('ECONNREFUSED') })
        );
    });

    // Rejecting is only for Pending Users: an Active or Disabled User keeps their data.
    it.each([UserState.ACTIVE, UserState.DISABLED])('refuses a User who is %s, and deletes and sends nothing', async (state) => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state });
        const { mailer, deps } = setup();

        await expect(rejectUser(deps, admin, peter.id)).rejects.toMatchObject({ code: UsersErrorCode.INVALID_USER_STATE });

        expect(await stateOf('peter')).toMatchObject({ state });
        expect(mailer.sent).toEqual([]);
    });

    it('refuses a User who does not exist, for example one another Admin has just rejected', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();
        await rejectUser(deps, admin, peter.id);

        await expect(rejectUser(deps, admin, peter.id)).rejects.toMatchObject({ code: UsersErrorCode.USER_NOT_FOUND });
        expect(mailer.sent).toHaveLength(1);
    });

    it('is refused to a User who is not an Admin, and deletes and sends nothing', async () => {
        const fero = await createUser('fero');
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();

        await expect(rejectUser(deps, fero, peter.id)).rejects.toMatchObject({ code: UsersErrorCode.FORBIDDEN });

        expect(await stateOf('peter')).toMatchObject({ state: UserState.PENDING });
        expect(mailer.sent).toEqual([]);
    });
});

describe('simultaneous decisions', () => {
    // The row lock lets exactly one decision through, so the person never hears both "approved" and "rejected".
    it('lets only one of a simultaneous approve and reject take effect, and sends exactly one email', async () => {
        const admin = await createAdmin();
        const jozef = await createAdmin('jozef');
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();

        const [approved, rejected] = await Promise.allSettled([
            approveUser(deps, admin, peter.id, LATER),
            rejectUser(deps, jozef, peter.id)
        ]);

        expect([approved.status, rejected.status].sort()).toEqual(['fulfilled', 'rejected']);
        expect(mailer.sent).toHaveLength(1);
        if (approved.status === 'fulfilled') {
            expect(await stateOf('peter')).toMatchObject({ state: UserState.ACTIVE });
            expect(mailer.sent[0]).toMatchObject({ template: 'user-approved' });
            expect(rejected).toMatchObject({ reason: { code: UsersErrorCode.INVALID_USER_STATE } });
        } else {
            expect(await stateOf('peter')).toBeNull();
            expect(mailer.sent[0]).toMatchObject({ template: 'user-rejected' });
            expect(approved).toMatchObject({ reason: { code: UsersErrorCode.USER_NOT_FOUND } });
        }
    });
});

/** The token in the link of an email sent to a new User, failing the test if the email is any other kind. */
function userCreatedTokenOf(email: Email | undefined): string {
    if (email?.template !== 'user-created') {
        throw new Error(`Expected a user-created email, got ${JSON.stringify(email)}`);
    }
    return new URL(email.variables.link).searchParams.get('token')!;
}

const NEW_PASSWORD = 'Abcdefghij12';

describe('createUser', () => {
    it('creates an Active User with the given Role and emails them that a User was created, with a link to set a password', async () => {
        const admin = await createAdmin();
        const { mailer, deps } = setup();

        const outcome = await createUserAsAdmin(deps, admin, { email: 'peter@example.com', username: 'peter', role: Role.ADMIN }, LATER);

        expect(outcome).toEqual({ notified: true, username: 'peter', email: 'peter@example.com' });
        expect(await db.user.findUnique({ where: { username: 'peter' }, select: { email: true, role: true, state: true } })).toEqual({
            email: 'peter@example.com',
            role: Role.ADMIN,
            state: UserState.ACTIVE
        });
        expect(mailer.sent).toHaveLength(1);
        expect(mailer.sent[0]).toMatchObject({
            to: 'peter@example.com',
            template: 'user-created',
            variables: { username: 'peter', validHours: 72 }
        });
        expect(mailer.sent[0].variables).toMatchObject({
            link: expect.stringMatching(/^https:\/\/car-log\.example\.com\/reset-password\?token=[A-Za-z0-9_-]{43}$/)
        });
    });

    it('sends a link that works for 72 hours and lets the new User set their password and log in', async () => {
        const admin = await createAdmin();
        const { mailer, deps } = setup();
        await createUserAsAdmin(deps, admin, { email: 'peter@example.com', username: 'peter', role: Role.USER }, LATER);
        const token = userCreatedTokenOf(mailer.sent[0]);

        await expect(checkPasswordResetToken(token, '2026-12-12T08:30:00')).rejects.toMatchObject({
            code: AuthErrorCode.RESET_TOKEN_EXPIRED
        });
        await resetPassword({ token, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }, '2026-12-12T08:29:59');

        expect(await db.user.findUnique({ where: { username: 'peter' }, select: { passwordSetAt: true } })).toEqual({
            passwordSetAt: toDbDateTime('2026-12-12T08:29:59')
        });
        await expect(login({ identifier: 'peter', password: NEW_PASSWORD }, '2026-12-12T08:30:00')).resolves.toMatchObject({
            token: expect.any(String)
        });
    });

    it('cannot be logged into before the User sets a password', async () => {
        const admin = await createAdmin();
        const { deps } = setup();
        await createUserAsAdmin(deps, admin, { email: 'peter@example.com', username: 'peter', role: Role.USER }, LATER);

        const { passwordHash } = (await db.user.findUnique({ where: { username: 'peter' }, select: { passwordHash: true } }))!;

        await expect(login({ identifier: 'peter', password: passwordHash }, LATER)).rejects.toMatchObject({
            code: AuthErrorCode.INVALID_CREDENTIALS
        });
        await expect(login({ identifier: 'peter', password: '' }, LATER)).rejects.toMatchObject({
            code: AuthErrorCode.INVALID_CREDENTIALS
        });
    });

    it.each([
        ['username', { email: 'other@example.com', username: 'Fero' }, UsersErrorCode.USERNAME_TAKEN],
        ['email', { email: 'FERO@example.com', username: 'other' }, UsersErrorCode.EMAIL_TAKEN]
    ])('refuses a %s that a User already has, ignoring letter case, and sends nothing', async (_, input, code) => {
        const admin = await createAdmin();
        await createUser('fero');
        const { mailer, deps } = setup();

        await expect(createUserAsAdmin(deps, admin, { ...input, role: Role.USER }, LATER)).rejects.toMatchObject({ code });

        expect(await db.user.count()).toBe(2);
        expect(mailer.sent).toEqual([]);
    });

    // The User exists either way; they can ask for a new link with "forgot password".
    it('keeps the User when the email cannot be sent, logs the failure and reports them not notified', async () => {
        const admin = await createAdmin();
        const errorLog = captureErrorLog();

        const outcome = await createUserAsAdmin(
            { mailer: failingMailer, appUrl: APP_URL },
            admin,
            { email: 'peter@example.com', username: 'peter', role: Role.USER },
            LATER
        );

        expect(outcome).toEqual({ notified: false, username: 'peter', email: 'peter@example.com' });
        expect(await stateOf('peter')).toEqual({ state: UserState.ACTIVE, updatedAt: toDbDateTime(LATER) });
        expect(errorLog).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ message: expect.stringContaining('ECONNREFUSED') })
        );
    });

    it('is refused to a User who is not an Admin, and creates and sends nothing', async () => {
        const fero = await createUser('fero');
        const { mailer, deps } = setup();

        await expect(
            createUserAsAdmin(deps, fero, { email: 'peter@example.com', username: 'peter', role: Role.ADMIN }, LATER)
        ).rejects.toMatchObject({ code: UsersErrorCode.FORBIDDEN });

        expect(await stateOf('peter')).toBeNull();
        expect(mailer.sent).toEqual([]);
    });
});

/** Logs a User in with a password set for the test, returning the session cookie's token. */
async function logIn(username: string): Promise<string> {
    await db.user.update({ where: { username }, data: { passwordHash: await hashPassword(NEW_PASSWORD) } });
    return (await login({ identifier: username, password: NEW_PASSWORD }, NOW)).token;
}

describe('disableUser', () => {
    it('makes an Active User Disabled and ends all of their sessions at once', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter');
        const phone = await logIn('peter');
        const laptop = await logIn('peter');

        await disableUser(admin, peter.id, LATER);

        expect(await stateOf('peter')).toEqual({ state: UserState.DISABLED, updatedAt: toDbDateTime(LATER) });
        expect(await db.session.count({ where: { userId: peter.id } })).toBe(0);
        expect(await resolveSession(phone, LATER)).toBeNull();
        expect(await resolveSession(laptop, LATER)).toBeNull();
    });

    it("leaves other Users' sessions alone", async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter');
        const fero = await createUser('fero');
        const ferosSession = await logIn('fero');

        await disableUser(admin, peter.id, LATER);

        expect(await resolveSession(ferosSession, LATER)).toMatchObject({ user: { id: fero.id } });
    });

    it('disables an Admin while another Admin stays Active', async () => {
        const admin = await createAdmin();
        const jozef = await createAdmin('jozef');

        await disableUser(admin, jozef.id, LATER);

        expect(await stateOf('jozef')).toMatchObject({ state: UserState.DISABLED });
    });

    it('lets an Admin disable themselves while another Admin stays Active', async () => {
        const admin = await createAdmin();
        await createAdmin('jozef');

        await disableUser(admin, admin.id, LATER);

        expect(await stateOf('jana')).toMatchObject({ state: UserState.DISABLED });
    });

    it('refuses to disable the last Active Admin, when they target themselves, and ends no session', async () => {
        const admin = await createAdmin();
        const session = await logIn('jana');
        // A Disabled Admin does not count.
        await createUser('jozef', { role: Role.ADMIN, state: UserState.DISABLED });

        await expect(disableUser(admin, admin.id, LATER)).rejects.toMatchObject({ code: UsersErrorCode.LAST_ADMIN });

        expect(await stateOf('jana')).toEqual({ state: UserState.ACTIVE, updatedAt: toDbDateTime(NOW) });
        expect(await resolveSession(session, LATER)).not.toBeNull();
    });

    // The new Admin cannot log in until they act on their email, which they may never do.
    it('refuses to disable the last Admin who has set a password, even when an Admin created by an Admin has not set one yet', async () => {
        const admin = await createAdmin();
        await createUser('jozef', { role: Role.ADMIN, hasPassword: false });

        await expect(disableUser(admin, admin.id, LATER)).rejects.toMatchObject({ code: UsersErrorCode.LAST_ADMIN });

        expect(await stateOf('jana')).toMatchObject({ state: UserState.ACTIVE });
    });

    it('disables an Admin who has not set a password yet, even when they would otherwise be the last Admin but one', async () => {
        const admin = await createAdmin();
        const jozef = await createUser('jozef', { role: Role.ADMIN, hasPassword: false });

        await disableUser(admin, jozef.id, LATER);

        expect(await stateOf('jozef')).toMatchObject({ state: UserState.DISABLED });
    });

    // Admins disabling each other at once must not leave the app without an Active Admin.
    it('keeps exactly one Active Admin when every Admin disables another at the same time', async () => {
        const admins = await Promise.all(['ada', 'bea', 'cyril', 'dana', 'emil', 'filip'].map((username) => createAdmin(username)));

        const results = await Promise.allSettled(
            admins.map((admin, index) => disableUser(admin, admins[(index + 1) % admins.length].id, LATER))
        );

        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(admins.length - 1);
        expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { code: UsersErrorCode.LAST_ADMIN } });
        expect(await db.user.count({ where: { role: Role.ADMIN, state: UserState.ACTIVE } })).toBe(1);
    });

    it.each([UserState.PENDING, UserState.DISABLED])('refuses a User who is %s', async (state) => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state });

        await expect(disableUser(admin, peter.id, LATER)).rejects.toMatchObject({ code: UsersErrorCode.INVALID_USER_STATE });

        expect(await stateOf('peter')).toEqual({ state, updatedAt: toDbDateTime(NOW) });
    });

    it('refuses a User who does not exist', async () => {
        const admin = await createAdmin();

        await expect(disableUser(admin, '0193a5e2-7c1d-7000-8000-000000000000', LATER)).rejects.toMatchObject({
            code: UsersErrorCode.USER_NOT_FOUND
        });
    });

    it('is refused to a User who is not an Admin, and changes nothing', async () => {
        const fero = await createUser('fero');
        const peter = await createUser('peter');

        await expect(disableUser(fero, peter.id, LATER)).rejects.toMatchObject({ code: UsersErrorCode.FORBIDDEN });

        expect(await stateOf('peter')).toMatchObject({ state: UserState.ACTIVE });
    });
});

describe('enableUser', () => {
    it('makes a Disabled User Active again, so they can log in', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.DISABLED });

        await enableUser(admin, peter.id, LATER);

        expect(await stateOf('peter')).toEqual({ state: UserState.ACTIVE, updatedAt: toDbDateTime(LATER) });
        await expect(logIn('peter')).resolves.toEqual(expect.any(String));
    });

    // A Pending User is approved, not enabled, so they get the Approval email.
    it.each([UserState.PENDING, UserState.ACTIVE])('refuses a User who is %s', async (state) => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state });

        await expect(enableUser(admin, peter.id, LATER)).rejects.toMatchObject({ code: UsersErrorCode.INVALID_USER_STATE });

        expect(await stateOf('peter')).toEqual({ state, updatedAt: toDbDateTime(NOW) });
    });

    it('refuses a User who does not exist', async () => {
        const admin = await createAdmin();

        await expect(enableUser(admin, '0193a5e2-7c1d-7000-8000-000000000000', LATER)).rejects.toMatchObject({
            code: UsersErrorCode.USER_NOT_FOUND
        });
    });

    it('is refused to a User who is not an Admin, and changes nothing', async () => {
        const fero = await createUser('fero');
        const peter = await createUser('peter', { state: UserState.DISABLED });

        await expect(enableUser(fero, peter.id, LATER)).rejects.toMatchObject({ code: UsersErrorCode.FORBIDDEN });

        expect(await stateOf('peter')).toMatchObject({ state: UserState.DISABLED });
    });
});

function roleOf(username: string) {
    return db.user.findUnique({ where: { username }, select: { role: true, updatedAt: true } });
}

describe('changeUserRole', () => {
    it('makes a User an Admin', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter');

        await changeUserRole(admin, peter.id, Role.ADMIN, LATER);

        expect(await roleOf('peter')).toEqual({ role: Role.ADMIN, updatedAt: toDbDateTime(LATER) });
    });

    it('makes an Admin a User while another Admin stays Active', async () => {
        const admin = await createAdmin();
        const jozef = await createAdmin('jozef');

        await changeUserRole(admin, jozef.id, Role.USER, LATER);

        expect(await roleOf('jozef')).toEqual({ role: Role.USER, updatedAt: toDbDateTime(LATER) });
    });

    it('lets an Admin make themselves a User while another Admin stays Active', async () => {
        const admin = await createAdmin();
        await createAdmin('jozef');

        await changeUserRole(admin, admin.id, Role.USER, LATER);

        expect(await roleOf('jana')).toMatchObject({ role: Role.USER });
    });

    it('changes the Role of a Disabled User, and demotes a Disabled Admin even when they are not the only Admin left', async () => {
        const admin = await createAdmin();
        await createUser('jozef', { role: Role.ADMIN, state: UserState.DISABLED });
        const jozef = (await db.user.findUnique({ where: { username: 'jozef' } }))!;

        await changeUserRole(admin, jozef.id, Role.USER, LATER);

        expect(await roleOf('jozef')).toMatchObject({ role: Role.USER });
    });

    it('refuses to make the last Active Admin a User, when they target themselves', async () => {
        const admin = await createAdmin();
        await createUser('jozef', { role: Role.ADMIN, state: UserState.DISABLED });

        await expect(changeUserRole(admin, admin.id, Role.USER, LATER)).rejects.toMatchObject({ code: UsersErrorCode.LAST_ADMIN });

        expect(await roleOf('jana')).toEqual({ role: Role.ADMIN, updatedAt: toDbDateTime(NOW) });
    });

    it('refuses to make the last Admin who has set a password a User, even when an Admin created by an Admin has not set one yet', async () => {
        const admin = await createAdmin();
        const { deps } = setup();
        await createUserAsAdmin(deps, admin, { email: 'jozef@example.com', username: 'jozef', role: Role.ADMIN }, LATER);

        await expect(changeUserRole(admin, admin.id, Role.USER, LATER)).rejects.toMatchObject({ code: UsersErrorCode.LAST_ADMIN });

        expect(await roleOf('jana')).toMatchObject({ role: Role.ADMIN });
    });

    it('lets the last Admin who had set a password step down once a new Admin has set theirs', async () => {
        const admin = await createAdmin();
        const { mailer, deps } = setup();
        await createUserAsAdmin(deps, admin, { email: 'jozef@example.com', username: 'jozef', role: Role.ADMIN }, LATER);
        const token = userCreatedTokenOf(mailer.sent[0]);
        await resetPassword({ token, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }, LATER);

        await changeUserRole(admin, admin.id, Role.USER, LATER);

        expect(await roleOf('jana')).toMatchObject({ role: Role.USER });
    });

    it('keeps exactly one Active Admin when every Admin demotes another at the same time', async () => {
        const admins = await Promise.all(['ada', 'bea', 'cyril', 'dana', 'emil', 'filip'].map((username) => createAdmin(username)));

        const results = await Promise.allSettled(
            admins.map((admin, index) => changeUserRole(admin, admins[(index + 1) % admins.length].id, Role.USER, LATER))
        );

        expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(admins.length - 1);
        expect(await db.user.count({ where: { role: Role.ADMIN, state: UserState.ACTIVE } })).toBe(1);
    });

    it('keeps an Active Admin when one Admin is disabled and the other demoted at the same time', async () => {
        const jana = await createAdmin('jana');
        const jozef = await createAdmin('jozef');

        await Promise.allSettled([disableUser(jana, jozef.id, LATER), changeUserRole(jozef, jana.id, Role.USER, LATER)]);

        expect(await db.user.count({ where: { role: Role.ADMIN, state: UserState.ACTIVE } })).toBe(1);
    });

    it('refuses a Pending User, who has no Role to use until approved', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });

        await expect(changeUserRole(admin, peter.id, Role.ADMIN, LATER)).rejects.toMatchObject({ code: UsersErrorCode.INVALID_USER_STATE });

        expect(await roleOf('peter')).toEqual({ role: Role.USER, updatedAt: toDbDateTime(NOW) });
    });

    it('refuses a User who does not exist', async () => {
        const admin = await createAdmin();

        await expect(changeUserRole(admin, '0193a5e2-7c1d-7000-8000-000000000000', Role.ADMIN, LATER)).rejects.toMatchObject({
            code: UsersErrorCode.USER_NOT_FOUND
        });
    });

    it('is refused to a User who is not an Admin, and changes nothing', async () => {
        const fero = await createUser('fero');

        await expect(changeUserRole(fero, fero.id, Role.ADMIN, LATER)).rejects.toMatchObject({ code: UsersErrorCode.FORBIDDEN });

        expect(await roleOf('fero')).toMatchObject({ role: Role.USER });
    });
});

describe('deleteUser', () => {
    it('permanently deletes a Disabled User with everything they own', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter');
        await logIn('peter');
        const { deps } = setup();
        await createUserAsAdmin(deps, admin, { email: 'eva@example.com', username: 'eva', role: Role.USER }, NOW);
        await disableUser(admin, peter.id, NOW);
        await db.passwordResetToken.create({
            data: { tokenHash: 'peters-token', userId: peter.id, expiresAt: toDbDateTime(LATER), createdAt: toDbDateTime(NOW) }
        });

        await deleteUser(admin, peter.id, 'peter');

        expect(await stateOf('peter')).toBeNull();
        expect(await db.passwordResetToken.count({ where: { userId: peter.id } })).toBe(0);
        expect(await db.session.count({ where: { userId: peter.id } })).toBe(0);
        // Nobody else's data goes with them.
        expect(await stateOf('eva')).toMatchObject({ state: UserState.ACTIVE });
        expect(await db.passwordResetToken.count()).toBe(1);
    });

    it('deletes a Disabled Admin', async () => {
        const admin = await createAdmin();
        await createUser('jozef', { role: Role.ADMIN, state: UserState.DISABLED });
        const jozef = (await db.user.findUnique({ where: { username: 'jozef' } }))!;

        await deleteUser(admin, jozef.id, 'jozef');

        expect(await stateOf('jozef')).toBeNull();
    });

    // Only a Disabled User can be deleted: an Active one is disabled first, a Pending one is rejected.
    it.each([UserState.ACTIVE, UserState.PENDING])('refuses a User who is %s, and deletes nothing', async (state) => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state });

        await expect(deleteUser(admin, peter.id, 'peter')).rejects.toMatchObject({ code: UsersErrorCode.INVALID_USER_STATE });

        expect(await stateOf('peter')).toMatchObject({ state });
    });

    it('refuses the Admin themselves, who are Active', async () => {
        const admin = await createAdmin();

        await expect(deleteUser(admin, admin.id, 'jana')).rejects.toMatchObject({ code: UsersErrorCode.INVALID_USER_STATE });
    });

    it.each([
        ['another username', 'fero'],
        ['an empty username', ''],
        ['the username in other letter case', 'Peter'],
        ['the username with surrounding spaces', ' peter ']
    ])('refuses a confirmation with %s, and deletes nothing', async (_, typed) => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.DISABLED });

        await expect(deleteUser(admin, peter.id, typed)).rejects.toMatchObject({ code: UsersErrorCode.USERNAME_MISMATCH });

        expect(await stateOf('peter')).toMatchObject({ state: UserState.DISABLED });
    });

    it('refuses a User who does not exist, for example one another Admin has just deleted', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.DISABLED });
        await deleteUser(admin, peter.id, 'peter');

        await expect(deleteUser(admin, peter.id, 'peter')).rejects.toMatchObject({ code: UsersErrorCode.USER_NOT_FOUND });
    });

    it('is refused to a User who is not an Admin, and deletes nothing', async () => {
        const fero = await createUser('fero');
        const peter = await createUser('peter', { state: UserState.DISABLED });

        await expect(deleteUser(fero, peter.id, 'peter')).rejects.toMatchObject({ code: UsersErrorCode.FORBIDDEN });

        expect(await stateOf('peter')).toMatchObject({ state: UserState.DISABLED });
    });
});
