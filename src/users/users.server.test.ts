import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryMailer } from '../../test/in-memory-mailer';
import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Role, UserState } from '../generated/prisma/client';
import type { Mailer } from '../mail/mailer.types';
import { UsersErrorCode } from './users.errors';
import { approveUser, listUsers, rejectUser } from './users.server';

const NOW = '2026-12-08T10:00:00';

afterEach(() => {
    vi.restoreAllMocks();
});

async function createUser(username: string, { role = Role.USER as Role, state = UserState.ACTIVE as UserState, createdAt = NOW } = {}) {
    return db.user.create({
        data: {
            username,
            email: `${username}@example.com`,
            passwordHash: 'not-a-real-hash',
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
