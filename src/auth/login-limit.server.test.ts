import { argon2 } from 'node:crypto';
import pg from 'pg';
import { beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { createInMemoryMailer } from '../../test/in-memory-mailer';
import { raceForLoginLimits, raceForUser } from '../../test/race';
import { createTestUser } from '../../test/test-user';
import { addMinutes } from '../calendar-date';
import { getEnv } from '../config/env.server';
import { db } from '../db.server';
import { UserState } from '../generated/prisma/client';
import { changePassword, changeUsername } from '../profile/profile.server';
import { AuthErrorCode } from './auth.errors';
import { clearLoginLimits, countLoginAttempt, deleteExpiredLoginLimits } from './login-limit.server';
import { requestPasswordReset, resetPassword } from './password-reset.server';
import { login } from './session.server';

// The real argon2, observed: whether a login checks the password, and how much work that is.
vi.mock('node:crypto', async (importOriginal) => {
    const crypto = await importOriginal<typeof import('node:crypto')>();
    return { ...crypto, argon2: vi.fn(crypto.argon2) };
});

const NOW = '2026-12-08T10:00:00';
const PASSWORD = 'Abcdefghij12';
const WRONG_PASSWORD = 'Abcdefghij13';
const NEW_PASSWORD = 'Zyxwvutsrq98';
const EMAIL = 'jana@example.com';

const { INVALID_CREDENTIALS, TOO_MANY_FAILED_LOGINS, USER_PENDING, USER_DISABLED } = AuthErrorCode;

const logIn = (identifier: string, now = NOW, password = PASSWORD) => login({ identifier, password }, now);

/** The error code a login is refused with, or 'logged in'. */
const outcomeOf = (identifier: string, now = NOW, password = PASSWORD) =>
    logIn(identifier, now, password).then(
        () => 'logged in',
        (error: { code: string }) => error.code
    );

/** Logs in with a wrong password `times` times, one after another. Returns each outcome. */
async function fail(times: number, identifier: string, now = NOW) {
    const outcomes: string[] = [];
    for (let i = 0; i < times; i++) {
        outcomes.push(await outcomeOf(identifier, now, WRONG_PASSWORD));
    }
    return outcomes;
}

const repeated = (outcome: string, times: number) => Array.from({ length: times }, () => outcome);

let warn: MockInstance<typeof console.warn>;

beforeAll(() => {
    // These tests log in hundreds of times, and the strength of the hash is not what they check.
    Object.assign(getEnv().passwordHashing, { memory: 64, passes: 1, parallelism: 1 });
});

beforeEach(() => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    warn.mockClear();
});

describe('the limit of failed logins', () => {
    it('refuses even the right password for a minute after 10 failures, and accepts it from then on', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });

        expect(await fail(10, 'jana')).toEqual(repeated(INVALID_CREDENTIALS, 10));

        expect(await outcomeOf('jana')).toBe(TOO_MANY_FAILED_LOGINS);
        expect(await outcomeOf('jana', '2026-12-08T10:00:59')).toBe(TOO_MANY_FAILED_LOGINS);
        expect(await outcomeOf('jana', '2026-12-08T10:01:00')).toBe('logged in');
    });

    it('does not refuse the right password after 9 failures', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(9, 'jana');

        expect(await outcomeOf('jana')).toBe('logged in');
    });

    it('counts only failures of the last 15 minutes', async () => {
        for (const username of ['jana', 'eva']) {
            await fail(1, username, '2026-12-08T10:00:00');
            await fail(8, username, '2026-12-08T10:14:00');
        }

        // A second before the first failure is 15 minutes old, it still counts: the next one is the tenth.
        expect(await fail(2, 'jana', '2026-12-08T10:14:59')).toEqual([INVALID_CREDENTIALS, TOO_MANY_FAILED_LOGINS]);
        // From then on it does not: the next one is the ninth.
        expect(await fail(3, 'eva', '2026-12-08T10:15:00')).toEqual([INVALID_CREDENTIALS, INVALID_CREDENTIALS, TOO_MANY_FAILED_LOGINS]);
    });

    it.each([
        ['a User', 'jana'],
        ['a username no User has', 'peter']
    ])('doubles the wait with each further failure, up to 15 minutes, for %s', async (_, identifier) => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, identifier);

        let now = NOW;
        for (const minutes of [1, 2, 4, 8, 15, 15]) {
            const end = addMinutes(now, minutes);
            const secondBefore = addMinutes(end, -1).replace(/:00$/, ':59');
            expect(await fail(1, identifier, secondBefore)).toEqual([TOO_MANY_FAILED_LOGINS]);
            expect(await fail(1, identifier, end)).toEqual([INVALID_CREDENTIALS]);
            now = end;
        }
    });

    it('does not make a wait longer for attempts during it', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana');

        await fail(20, 'jana', '2026-12-08T10:00:30');

        expect(await outcomeOf('jana', '2026-12-08T10:01:00')).toBe('logged in');
    });

    it('starts counting from zero 15 minutes after a wait, and not before', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await createTestUser('eva', NOW, { password: PASSWORD });
        await fail(10, 'jana');
        await fail(10, 'eva');

        // The wait of both ended at 10:01:00.
        expect(await fail(2, 'jana', '2026-12-08T10:15:59')).toEqual([INVALID_CREDENTIALS, TOO_MANY_FAILED_LOGINS]);
        expect(await fail(11, 'eva', '2026-12-08T10:16:00')).toEqual([...repeated(INVALID_CREDENTIALS, 10), TOO_MANY_FAILED_LOGINS]);
    });

    it('does not check the password during the wait', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana');
        vi.mocked(argon2).mockClear();

        await outcomeOf('jana');

        expect(argon2).not.toHaveBeenCalled();
    });

    it('does not stop other Users', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await createTestUser('eva', NOW, { password: PASSWORD });
        await fail(10, 'jana');

        expect(await outcomeOf('eva')).toBe('logged in');
        expect(await outcomeOf('jana')).toBe(TOO_MANY_FAILED_LOGINS);
    });

    it.each([
        [UserState.PENDING, USER_PENDING],
        [UserState.DISABLED, USER_DISABLED]
    ])('counts the right password of a %s User as a failure', async (state, code) => {
        await createTestUser('jana', NOW, { state, password: PASSWORD });

        for (let i = 0; i < 10; i++) {
            expect(await outcomeOf('jana')).toBe(code);
        }

        expect(await outcomeOf('jana')).toBe(TOO_MANY_FAILED_LOGINS);
        // The User's state is not revealed again before the wait is over.
        expect(await outcomeOf('jana', '2026-12-08T10:01:00')).toBe(code);
    });
});

describe('a wait when the clock is set back an hour at the end of daylight saving', () => {
    it.each([
        ['is still running', '2026-10-25T02:59:30'],
        ['ended earlier in the hour that repeats', '2026-10-25T02:05:00']
    ])('does not go on for the extra hour if it %s', async (_, reached) => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await createTestUser('eva', NOW, { password: PASSWORD });
        await fail(10, 'jana', reached);
        await fail(10, 'eva', reached);

        expect(await outcomeOf('jana', '2026-10-25T02:00:00')).toBe('logged in');
        // Through the other identifier too, where only the User's own count is in its wait.
        expect(await outcomeOf('eva@example.com', '2026-10-25T02:00:00')).toBe('logged in');
    });

    it('may hold once more when the clock reaches its time again, from a minute before it', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana', '2026-10-25T02:30:00');

        expect(await outcomeOf('jana', '2026-10-25T02:29:00')).toBe(TOO_MANY_FAILED_LOGINS);
        expect(await outcomeOf('jana', '2026-10-25T02:30:59')).toBe(TOO_MANY_FAILED_LOGINS);
        expect(await outcomeOf('jana', '2026-10-25T02:28:59')).toBe('logged in');
    });

    it('is not mistaken for that by an attempt that read the clock just before the wait started', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana', '2026-12-08T10:00:01');

        expect(await outcomeOf('jana', '2026-12-08T10:00:00')).toBe(TOO_MANY_FAILED_LOGINS);
        expect(await outcomeOf(EMAIL, '2026-12-08T10:00:00')).toBe(INVALID_CREDENTIALS);
    });
});

describe('the ways to type one User', () => {
    it.each([
        ['username', 'jana', 'JANA'],
        ['email', EMAIL, 'Jana@Example.COM']
    ])('counts a %s in any letter case together', async (_, lower, upper) => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(5, lower);
        await fail(5, upper);

        expect(await outcomeOf(lower)).toBe(TOO_MANY_FAILED_LOGINS);
        expect(await outcomeOf(upper)).toBe(TOO_MANY_FAILED_LOGINS);
    });

    it.each([
        ['the username', 'jana', EMAIL],
        ['the email', EMAIL, 'jana']
    ])('refuses the right password through the other one after 10 failures with %s, until the wait is over', async (_, used, other) => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, used);

        // Refused as a wrong password would be: a request to try later would reveal that the two belong together.
        expect(await outcomeOf(other)).toBe(INVALID_CREDENTIALS);
        expect(await outcomeOf(other, '2026-12-08T10:00:59')).toBe(INVALID_CREDENTIALS);
        expect(await outcomeOf(other, '2026-12-08T10:01:00')).toBe('logged in');
    });

    it('does not accept the right password after 10 failures split between the username and the email', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(5, 'jana');
        await fail(5, EMAIL);

        expect(await outcomeOf('jana')).toBe(INVALID_CREDENTIALS);
        expect(await outcomeOf(EMAIL)).toBe(INVALID_CREDENTIALS);
        expect(await outcomeOf('jana', '2026-12-08T10:01:00')).toBe('logged in');
    });

    it('does not make the wait longer for attempts through the other one', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana');

        await fail(5, EMAIL, '2026-12-08T10:00:30');

        expect(await outcomeOf('jana', '2026-12-08T10:01:00')).toBe('logged in');
    });
});

describe('a User who gets a new username', () => {
    it('keeps their count', async () => {
        const user = await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana');

        await changeUsername(user, { username: 'jana.nova' }, NOW);

        expect(await outcomeOf('jana.nova')).toBe(INVALID_CREDENTIALS);
        expect(await outcomeOf('jana.nova', '2026-12-08T10:01:00')).toBe('logged in');
    });
});

describe('a username or email that no User has', () => {
    /** What a visitor sees who alternates between a username and an email, during and between the waits. */
    async function answersWhenAlternating(username: string, email: string) {
        const answers: string[] = [];
        for (const now of ['2026-12-08T10:00:00', '2026-12-08T10:00:30', '2026-12-08T10:01:00', '2026-12-08T10:03:00']) {
            for (let i = 0; i < 7; i++) {
                answers.push(await outcomeOf(username, now, WRONG_PASSWORD));
                answers.push(await outcomeOf(email, now, WRONG_PASSWORD));
                answers.push(await outcomeOf(username, now, WRONG_PASSWORD));
            }
        }
        return answers;
    }

    it('is answered the same way as those of one User, also when alternating between them', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });

        const answers = await answersWhenAlternating('jana', EMAIL);

        expect(answers).toEqual(await answersWhenAlternating('peter', 'peter@example.com'));
        expect(new Set(answers)).toEqual(new Set([INVALID_CREDENTIALS, TOO_MANY_FAILED_LOGINS]));
    });

    it.each([
        ['within the limit', []],
        ['during the wait', ['same']],
        ["during the User's wait caused through the other one", ['other']]
    ])('costs the same database statements and password hashing as one of a User %s', async (_, exhausted) => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        // The first unknown username also makes the dummy hash, once per server start.
        await fail(1, 'somebody');
        // Every statement of a transaction runs on a pg client, so this sees what the database is asked to do.
        const query = vi.spyOn(pg.Client.prototype, 'query');
        const workOf = async (identifier: string, other: string) => {
            await fail(exhausted.length * 10, exhausted[0] === 'other' ? other : identifier);
            query.mockClear();
            vi.mocked(argon2).mockClear();
            await fail(1, identifier);
            const calls = query.mock.calls as unknown as [string | { text: string }][];
            const statements = calls.map(([statement]) => (typeof statement === 'string' ? statement : statement.text));
            return { statements, hashes: vi.mocked(argon2).mock.calls.length };
        };

        const forUser = await workOf('jana', EMAIL);

        expect(forUser.statements.some((statement) => statement.includes('LoginLimit'))).toBe(true);
        expect(await workOf('peter', 'peter@example.com')).toEqual(forUser);
        query.mockRestore();
    });

    it('keeps no trace of what was typed', async () => {
        await fail(10, PASSWORD);

        expect(JSON.stringify(await db.loginLimit.findMany())).not.toMatch(new RegExp(PASSWORD, 'i'));
        expect(JSON.stringify(warn.mock.calls)).not.toMatch(new RegExp(PASSWORD, 'i'));
    });

    it('is grouped by the password pepper, so the groups cannot be worked out without it', async () => {
        await fail(1, 'peter');
        const { passwordHashing } = getEnv();
        const { pepper } = passwordHashing;
        passwordHashing.pepper = `another ${pepper}`;
        try {
            await fail(1, 'peter');
        } finally {
            passwordHashing.pepper = pepper;
        }

        // Two counts in one group, and two in another.
        expect(await db.loginLimit.count()).toBe(4);
    });

    it('is counted in one of 262144 groups, so made-up ones take only so much storage', async () => {
        for (let i = 0; i < 20; i++) {
            await fail(1, `made-up-${i}`);
        }

        const groups = (await db.loginLimit.findMany()).map(({ key }) => Number(key.split(':')[1]));
        expect(groups).toHaveLength(40);
        expect(Math.max(...groups)).toBeLessThan(262_144);
    });

    it('is still refused once a User with it is created, so that this stays unnoticed', async () => {
        await fail(10, 'jana');

        await createTestUser('jana', NOW, { password: PASSWORD });

        expect(await outcomeOf('jana')).toBe(TOO_MANY_FAILED_LOGINS);
        expect(await outcomeOf('jana', '2026-12-08T10:01:00')).toBe('logged in');
    });

    it('cannot push out the count of a User', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana');

        for (let i = 0; i < 100; i++) {
            await fail(1, `made-up-${i}`);
        }

        expect(await outcomeOf('jana')).toBe(TOO_MANY_FAILED_LOGINS);
    });
});

describe('clearing the count', () => {
    it.each([
        ['username', 'jana'],
        ['email', EMAIL]
    ])('happens at a successful login with the %s, for both', async (_, identifier) => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(4, 'jana');
        await fail(5, EMAIL);

        await logIn(identifier);

        expect(await db.loginLimit.count()).toBe(0);
        expect(await fail(9, 'jana')).toEqual(repeated(INVALID_CREDENTIALS, 9));
        expect(await outcomeOf('jana')).toBe('logged in');
    });

    it('starts again from a wait of 1 minute after a successful login', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana', '2026-12-08T10:00:00');
        await fail(1, 'jana', '2026-12-08T10:01:00');
        await logIn('jana', '2026-12-08T10:03:00');

        await fail(10, 'jana', '2026-12-08T10:03:00');

        expect(await outcomeOf('jana', '2026-12-08T10:03:59')).toBe(TOO_MANY_FAILED_LOGINS);
        expect(await outcomeOf('jana', '2026-12-08T10:04:00')).toBe('logged in');
    });

    it('happens at a password reset, which works during the wait, for the username and the email', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana');
        await fail(10, EMAIL);
        const mailer = createInMemoryMailer();

        await requestPasswordReset({ mailer, appUrl: 'https://app.example.com' }, { identifier: 'jana' }, NOW);
        // The email is sent after the answer.
        await vi.waitFor(() => expect(mailer.sent).toHaveLength(1));
        // Asking for the link clears nothing: anyone can do that.
        expect(await outcomeOf('jana')).toBe(TOO_MANY_FAILED_LOGINS);
        const token = new URL((mailer.sent[0].variables as { link: string }).link).searchParams.get('token')!;
        await resetPassword({ token, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD }, NOW);

        expect(await db.loginLimit.count()).toBe(0);
        expect(await outcomeOf('jana', NOW, NEW_PASSWORD)).toBe('logged in');
        expect(await outcomeOf(EMAIL, NOW, NEW_PASSWORD)).toBe('logged in');
    });

    it('happens when they change their password', async () => {
        const user = await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana');
        await fail(10, EMAIL);

        const change = { currentPassword: PASSWORD, password: NEW_PASSWORD, passwordConfirmation: NEW_PASSWORD };
        await changePassword(user, 'own-session', change, NOW);

        expect(await outcomeOf('jana', NOW, NEW_PASSWORD)).toBe('logged in');
        expect(await outcomeOf(EMAIL, NOW, NEW_PASSWORD)).toBe('logged in');
    });

    it('leaves the counts of others alone', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await createTestUser('eva', NOW, { password: PASSWORD });
        await fail(10, 'eva');
        await fail(10, 'peter');

        await logIn('jana');

        expect(await outcomeOf('eva')).toBe(TOO_MANY_FAILED_LOGINS);
        expect(await outcomeOf('peter')).toBe(TOO_MANY_FAILED_LOGINS);
    });
});

describe('simultaneous logins', () => {
    const wrong = (identifier: string) => () => outcomeOf(identifier, NOW, WRONG_PASSWORD);
    const right = () => outcomeOf('jana');
    const values = (outcomes: PromiseSettledResult<unknown>[]) =>
        outcomes.map((outcome) => outcome.status === 'fulfilled' && outcome.value);

    it.each([
        ['a User', 'jana'],
        ['a username no User has', 'peter']
    ])('check no more passwords than the limit allows for %s', async (_, identifier) => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(9, identifier);
        vi.mocked(argon2).mockClear();

        const outcomes = await raceForLoginLimits(Array.from({ length: 5 }, () => wrong(identifier)));

        expect(values(outcomes).sort()).toEqual([INVALID_CREDENTIALS, ...repeated(TOO_MANY_FAILED_LOGINS, 4)]);
        expect(argon2).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['a User', 'jana'],
        ['a username no User has', 'peter']
    ])('check only 10 passwords of 30 for %s without a count yet', async (_, identifier) => {
        await createTestUser('jana', NOW, { password: PASSWORD });

        const outcomes = await Promise.all(Array.from({ length: 30 }, wrong(identifier)));

        expect(outcomes.sort()).toEqual([...repeated(INVALID_CREDENTIALS, 10), ...repeated(TOO_MANY_FAILED_LOGINS, 20)]);
    });

    it('check only one password once a wait is over', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(10, 'jana');

        const afterWait = () => outcomeOf('jana', '2026-12-08T10:01:00', WRONG_PASSWORD);
        const outcomes = await raceForLoginLimits(Array.from({ length: 5 }, () => afterWait));

        expect(values(outcomes).sort()).toEqual([INVALID_CREDENTIALS, ...repeated(TOO_MANY_FAILED_LOGINS, 4)]);
    });

    it('do not get past the limit by using both the username and the email', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(5, 'jana');
        await fail(4, EMAIL);

        const outcomes = await raceForLoginLimits([wrong('jana'), wrong(EMAIL)]);

        expect(values(outcomes)).toEqual([INVALID_CREDENTIALS, INVALID_CREDENTIALS]);
        // Only one of them was the tenth failure; the other came during the wait, so it did not start one as well.
        expect(warn).toHaveBeenCalledTimes(1);
        expect(await outcomeOf('jana', '2026-12-08T10:00:59')).toBe(INVALID_CREDENTIALS);
        expect(await outcomeOf('jana', '2026-12-08T10:01:00')).toBe('logged in');
    });

    it('refuse the right password when another failure reached the limit first', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(9, 'jana');

        const outcomes = await raceForLoginLimits([right, wrong('jana')], { lastFirst: true });

        expect(values(outcomes)).toEqual([TOO_MANY_FAILED_LOGINS, INVALID_CREDENTIALS]);
    });

    it('let in the right password that was within the limit, though others reach it meanwhile, and clear the count', async () => {
        const user = await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(7, 'jana');

        // The right one is counted, then waits for the User's row while the others fail.
        const [loggedIn, failed] = await raceForUser(user.id, [right, () => fail(3, 'jana')]);

        expect(values([loggedIn, failed])).toEqual(['logged in', [INVALID_CREDENTIALS, INVALID_CREDENTIALS, TOO_MANY_FAILED_LOGINS]]);
        expect(await db.loginLimit.count()).toBe(0);
        expect(await outcomeOf('jana')).toBe('logged in');
    });
});

describe('clearLoginLimits at the same moment as an attempt', () => {
    it('locks the counts in the same order, so the two do not deadlock', async () => {
        const jana = { id: '019b0000-0000-7000-8000-000000000001', username: 'jana', email: EMAIL };
        // Only the username's count exists, so only it is kept locked: clearing stops there. If it had locked the User's
        // count before, the attempt with the email would hold the email's count, which clearing needs next, and wait for
        // the User's.
        await countLoginAttempt('jana', undefined, NOW);

        const outcomes = await raceForLoginLimits([
            () => db.$transaction((tx) => clearLoginLimits(tx, jana, NOW)),
            () => countLoginAttempt(EMAIL, jana.id, NOW)
        ]);

        expect(outcomes.map(({ status }) => status)).toEqual(['fulfilled', 'fulfilled']);
    });
});

describe('the log', () => {
    const startOfWait = (minutes: number) => [`Too many failed logins: refusing more of the same for ${minutes} min`];

    it('says that a wait starts, the same for a User as for nobody, and never what was typed', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        const logged = async (identifier: string) => {
            warn.mockClear();
            await fail(9, identifier);
            expect(warn).not.toHaveBeenCalled();
            await fail(3, identifier);
            await fail(3, identifier, '2026-12-08T10:01:00');
            return warn.mock.calls;
        };

        expect(await logged('jana')).toEqual([startOfWait(1), startOfWait(2)]);
        expect(await logged('peter\nforged line')).toEqual([startOfWait(1), startOfWait(2)]);
    });

    it.each([
        ['one User', 'jana', EMAIL],
        ['nobody', 'peter', 'peter@example.com']
    ])('says so for the username and then for the email of %s', async (_, username, email) => {
        await createTestUser('jana', NOW, { password: PASSWORD });

        await fail(10, username);
        await fail(10, email, '2026-12-08T10:00:30');

        expect(warn.mock.calls).toEqual([startOfWait(1), startOfWait(1)]);
    });

    it('says nothing about a wait that a right password did not start', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(9, 'jana');

        await logIn('jana');

        expect(warn).not.toHaveBeenCalled();
    });
});

describe('deleteExpiredLoginLimits', () => {
    it('deletes counts from 15 minutes after the last failure, or after the wait, and keeps the others', async () => {
        await createTestUser('jana', NOW, { password: PASSWORD });
        await fail(1, 'peter');
        await fail(10, 'jana');

        expect(await deleteExpiredLoginLimits('2026-12-08T10:14:59')).toBe(0);
        // Each attempt has two counts: of what was typed, and of the User or of no User.
        expect(await deleteExpiredLoginLimits('2026-12-08T10:15:00')).toBe(2);
        expect(await deleteExpiredLoginLimits('2026-12-08T10:15:59')).toBe(0);
        expect(await db.loginLimit.count()).toBe(2);
        expect(await deleteExpiredLoginLimits('2026-12-08T10:16:00')).toBe(2);
        expect(await deleteExpiredLoginLimits('2026-12-08T10:16:00')).toBe(0);
    });

    it('skips a count that is in use instead of waiting for it', async () => {
        await fail(1, 'peter');
        const later = '2026-12-08T11:00:00';

        const [deleted] = await raceForLoginLimits([() => deleteExpiredLoginLimits(later)]);

        expect(deleted).toEqual({ status: 'fulfilled', value: 0 });
        expect(await deleteExpiredLoginLimits(later)).toBe(2);
    });
});
