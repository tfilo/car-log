import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VehiclesError, VehiclesErrorCode } from '../vehicles/vehicles.errors';
import type { SessionUser } from './auth.types';
import { requireSessionUser } from './require-session-user.server';
import { readSessionUser } from './session-cookie.server';

vi.mock('./session-cookie.server', () => ({ readSessionUser: vi.fn() }));

const jana: SessionUser = { id: '0193a5e2-7c1d-7000-8000-000000000000', username: 'jana', email: 'jana@example.com', role: 'USER' };

describe('requireSessionUser', () => {
    beforeEach(() => {
        vi.mocked(readSessionUser).mockReset();
    });

    it("returns the session's User, reading the session once and making no refusal", async () => {
        vi.mocked(readSessionUser).mockResolvedValue(jana);
        const refusal = vi.fn(() => new VehiclesError(VehiclesErrorCode.UNAUTHENTICATED));

        expect(await requireSessionUser(refusal)).toBe(jana);

        expect(readSessionUser).toHaveBeenCalledTimes(1);
        expect(refusal).not.toHaveBeenCalled();
    });

    it.each([
        ['error', new VehiclesError(VehiclesErrorCode.UNAUTHENTICATED)],
        ['response', new Response(null, { status: 401 })]
    ])("throws the caller's own %s without a User, reading the session once", async (_, refusal) => {
        vi.mocked(readSessionUser).mockResolvedValue(null);

        await expect(requireSessionUser(() => refusal)).rejects.toBe(refusal);

        expect(readSessionUser).toHaveBeenCalledTimes(1);
    });
});
