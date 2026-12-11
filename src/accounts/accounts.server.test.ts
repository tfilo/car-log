import { describe, expect, it } from 'vitest';
import { createInMemoryMailer } from '../../test/in-memory-mailer';
import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { toDbDateTime } from '../date-time.server';
import { Role, UserState } from '../generated/prisma/client';
import { AccountErrorCode } from './accounts.errors';
import { approveUser, listUsers, rejectUser } from './accounts.server';

const NOW = '2026-12-08T10:00:00';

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

function stateOf(username: string) {
    return db.user.findUnique({ where: { username }, select: { state: true, updatedAt: true } });
}

describe('listUsers', () => {
    it('lists Pending accounts first, longest waiting first, then everyone else by username, each with their state and Role', async () => {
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

        await expect(listUsers(user)).rejects.toMatchObject({ code: AccountErrorCode.FORBIDDEN });
    });
});

describe('approveUser', () => {
    it('makes a Pending account Active and emails the person that it was approved', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();

        await approveUser(deps, admin, peter.id, LATER);

        expect(await stateOf('peter')).toEqual({ state: UserState.ACTIVE, updatedAt: toDbDateTime(LATER) });
        expect(mailer.sent).toEqual([
            { to: 'peter@example.com', template: 'account-approved', variables: { username: 'peter', loginLink: `${APP_URL}/login` } }
        ]);
    });

    // The person must hear about the decision, so the Admin sees the failure and can try again.
    it('keeps the account Pending when the email cannot be sent', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const failingMailer = { send: () => Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:1025')) };

        await expect(approveUser({ mailer: failingMailer, appUrl: APP_URL }, admin, peter.id, LATER)).rejects.toThrow('ECONNREFUSED');

        expect(await stateOf('peter')).toMatchObject({ state: UserState.PENDING });
    });

    it.each([UserState.ACTIVE, UserState.DISABLED])('refuses an account that is %s, and changes and sends nothing', async (state) => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state });
        const { mailer, deps } = setup();

        await expect(approveUser(deps, admin, peter.id, LATER)).rejects.toMatchObject({ code: AccountErrorCode.INVALID_ACCOUNT_STATE });

        expect(await stateOf('peter')).toEqual({ state, updatedAt: toDbDateTime(NOW) });
        expect(mailer.sent).toEqual([]);
    });

    it('refuses an account that does not exist', async () => {
        const admin = await createAdmin();
        const { mailer, deps } = setup();

        await expect(approveUser(deps, admin, '0193a5e2-7c1d-7000-8000-000000000000', LATER)).rejects.toMatchObject({
            code: AccountErrorCode.USER_NOT_FOUND
        });
        expect(mailer.sent).toEqual([]);
    });

    it('is refused to a User who is not an Admin, and changes and sends nothing', async () => {
        const fero = await createUser('fero');
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();

        await expect(approveUser(deps, fero, peter.id, LATER)).rejects.toMatchObject({ code: AccountErrorCode.FORBIDDEN });

        expect(await stateOf('peter')).toMatchObject({ state: UserState.PENDING });
        expect(mailer.sent).toEqual([]);
    });
});

describe('rejectUser', () => {
    it('deletes a Pending account and emails the person that it was rejected', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();

        await rejectUser(deps, admin, peter.id);

        expect(await stateOf('peter')).toBeNull();
        expect(mailer.sent).toEqual([{ to: 'peter@example.com', template: 'account-rejected', variables: { username: 'peter' } }]);
    });

    it('keeps the Pending account when the email cannot be sent', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const failingMailer = { send: () => Promise.reject(new Error('connect ECONNREFUSED 127.0.0.1:1025')) };

        await expect(rejectUser({ mailer: failingMailer, appUrl: APP_URL }, admin, peter.id)).rejects.toThrow('ECONNREFUSED');

        expect(await stateOf('peter')).toMatchObject({ state: UserState.PENDING });
    });

    // Rejecting is only for Pending accounts: an Active or Disabled User keeps their data.
    it.each([UserState.ACTIVE, UserState.DISABLED])('refuses an account that is %s, and deletes and sends nothing', async (state) => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state });
        const { mailer, deps } = setup();

        await expect(rejectUser(deps, admin, peter.id)).rejects.toMatchObject({ code: AccountErrorCode.INVALID_ACCOUNT_STATE });

        expect(await stateOf('peter')).toMatchObject({ state });
        expect(mailer.sent).toEqual([]);
    });

    it('refuses an account that does not exist, for example one another Admin has just rejected', async () => {
        const admin = await createAdmin();
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();
        await rejectUser(deps, admin, peter.id);

        await expect(rejectUser(deps, admin, peter.id)).rejects.toMatchObject({ code: AccountErrorCode.USER_NOT_FOUND });
        expect(mailer.sent).toHaveLength(1);
    });

    it('is refused to a User who is not an Admin, and deletes and sends nothing', async () => {
        const fero = await createUser('fero');
        const peter = await createUser('peter', { state: UserState.PENDING });
        const { mailer, deps } = setup();

        await expect(rejectUser(deps, fero, peter.id)).rejects.toMatchObject({ code: AccountErrorCode.FORBIDDEN });

        expect(await stateOf('peter')).toMatchObject({ state: UserState.PENDING });
        expect(mailer.sent).toEqual([]);
    });
});
