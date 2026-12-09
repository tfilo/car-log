import { describe, expect, it, vi } from 'vitest';
import { AuthErrorCode } from './auth.errors';
import { runAuthAction } from './run-auth-action';

describe('runAuthAction', () => {
    it('passes a success or a refusal through unchanged', async () => {
        await expect(runAuthAction(async () => ({ ok: true, value: 42 }))).resolves.toEqual({ ok: true, value: 42 });
        await expect(runAuthAction(async () => ({ ok: false, error: AuthErrorCode.TOKEN_USED }))).resolves.toEqual({
            ok: false,
            error: AuthErrorCode.TOKEN_USED
        });
    });

    it('turns any other failure, such as an unreachable mail server, into UNEXPECTED', async () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        await expect(
            runAuthAction(async () => {
                throw new Error('connect ECONNREFUSED 127.0.0.1:1025');
            })
        ).resolves.toEqual({ ok: false, error: 'UNEXPECTED' });

        consoleError.mockRestore();
    });
});
