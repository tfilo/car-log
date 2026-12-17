import { expect, vi } from 'vitest';
import { db } from '../src/db.server';

/** How many database connections are waiting for a lock another one holds. */
async function connectionsWaitingForLock(): Promise<number> {
    const [{ count }] = await db.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS count FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    return count;
}

/**
 * Runs service calls that change one User so that they overlap every time, instead of only when the timing happens to
 * be right: the User's row is kept locked until every call waits for a lock (or has already finished), and only then
 * released. The calls start one after another, in the given order or, with `lastFirst`, in the opposite one, so a test
 * can let either side come first. Returns how each call ended, in the order the calls were given.
 */
export async function raceForUser(
    userId: string,
    calls: (() => Promise<unknown>)[],
    { lastFirst = false } = {}
): Promise<PromiseSettledResult<unknown>[]> {
    const outcomes: Promise<PromiseSettledResult<unknown>>[] = [];
    let finished = 0;
    await db.$transaction(
        async (tx) => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
            for (const call of lastFirst ? [...calls].reverse() : calls) {
                outcomes.push(
                    Promise.allSettled([call()]).then(([outcome]) => {
                        finished += 1;
                        return outcome;
                    })
                );
                await vi.waitFor(async () => expect(finished + (await connectionsWaitingForLock())).toBe(outcomes.length), {
                    timeout: 4000,
                    interval: 10
                });
            }
        },
        { timeout: 10_000 }
    );
    const ended = await Promise.all(outcomes);
    return lastFirst ? ended.reverse() : ended;
}

/** Fails the test unless the call succeeded or was refused with this domain error: never, say, with a database error. */
export function expectSucceededOrRefused(outcome: PromiseSettledResult<unknown>, code: string) {
    if (outcome.status === 'rejected') {
        expect(outcome.reason).toMatchObject({ code });
    }
}

/** Fails the test unless exactly one call succeeded and every other one was refused with this domain error. */
export function expectOneSucceeded(outcomes: PromiseSettledResult<unknown>[], code: string) {
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    outcomes.forEach((outcome) => expectSucceededOrRefused(outcome, code));
}
