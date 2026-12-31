import { expect, vi } from 'vitest';
import { db } from '../src/db.server';
import { Prisma } from '../src/generated/prisma/client';

/** How many database connections are waiting for a lock another one holds. */
async function connectionsWaitingForLock(): Promise<number> {
    const [{ count }] = await db.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS count FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    return count;
}

type RaceOptions = { lastFirst?: boolean };

/**
 * Runs service calls so that they overlap every time, instead of only when the timing happens to be right: the rows
 * that `lockRows` selects are kept locked until every call waits for a lock (or has already finished), and only then
 * released. The calls start one after another, in the given order or, with `lastFirst`, in the opposite one, so a test
 * can let either side come first. Returns how each call ended, in the order the calls were given.
 */
async function raceForRows(
    lockRows: Prisma.Sql[],
    calls: (() => Promise<unknown>)[],
    { lastFirst = false }: RaceOptions
): Promise<PromiseSettledResult<unknown>[]> {
    const outcomes: Promise<PromiseSettledResult<unknown>>[] = [];
    let finished = 0;
    await db.$transaction(
        async (tx) => {
            for (const query of lockRows) {
                await tx.$queryRaw(query);
            }
            for (const call of lastFirst ? [...calls].reverse() : calls) {
                outcomes.push(
                    Promise.allSettled([call()]).then(([outcome]) => {
                        finished += 1;
                        return outcome;
                    })
                );
                await vi.waitFor(async () => expect(finished + (await connectionsWaitingForLock())).toBe(outcomes.length), {
                    timeout: 2000,
                    interval: 10
                });
            }
        },
        { timeout: 10_000 }
    );
    const ended = await Promise.all(outcomes);
    return lastFirst ? ended.reverse() : ended;
}

/** Runs service calls that change one User so that they overlap, by keeping the User's row locked (`raceForRows`). */
export async function raceForUser(userId: string, calls: (() => Promise<unknown>)[], options: RaceOptions = {}) {
    return raceForRows([Prisma.sql`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`], calls, options);
}

/** Runs logins so that they overlap, by keeping every count of failed logins stored so far locked (`raceForRows`). */
export async function raceForLoginLimits(calls: (() => Promise<unknown>)[], options: RaceOptions = {}) {
    return raceForRows([Prisma.sql`SELECT id FROM "LoginLimit" FOR UPDATE`], calls, options);
}

/**
 * Runs service calls that change records of one Vehicle so that they overlap (`raceForRows`). It keeps the Vehicle's
 * records locked, not the Vehicle itself: a call then stops at its write, after its checks. Calls that did not lock the
 * Vehicle would all pass their checks before any of them writes, so the test would notice.
 */
export async function raceForVehicle(vehicleId: string, calls: (() => Promise<unknown>)[], options: RaceOptions = {}) {
    const tables = ['VehicleFuel', 'Refueling', 'Category', 'Expense'];
    return raceForRows(
        tables.map((table) => Prisma.sql`SELECT 1 FROM ${Prisma.raw(`"${table}"`)} WHERE "vehicleId" = ${vehicleId}::uuid FOR UPDATE`),
        calls,
        options
    );
}

/** Fails the test unless the call succeeded or was refused with this domain error: never, say, with a database error. */
export function expectSucceededOrRefused(outcome: PromiseSettledResult<unknown>, code: string) {
    if (outcome.status === 'rejected') {
        expect(outcome.reason).toMatchObject({ code });
    }
}

/**
 * Fails the test unless exactly one call succeeded and every other one was refused with this domain error. Calls that
 * are refused for different reasons take a list, with each call's own error in the order of the calls.
 */
export function expectOneSucceeded(outcomes: PromiseSettledResult<unknown>[], code: string | string[]) {
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    outcomes.forEach((outcome, index) => expectSucceededOrRefused(outcome, typeof code === 'string' ? code : code[index]));
}
