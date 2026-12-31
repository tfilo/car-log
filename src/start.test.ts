import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { execValidator } from '@tanstack/react-start';
import { notFound, redirect } from '@tanstack/react-router';
import { PrismaPg } from '@prisma/adapter-pg';
import type { z } from 'zod';
import { toResult } from './action-result';
import { AuthError, AuthErrorCode, isAuthError } from './auth/auth.errors';
import { loginSchema, registrationStartSchema } from './auth/auth.schema';
import { startRegistration } from './auth/registration.server';
import { login } from './auth/session.server';
import { PrismaClient } from './generated/prisma/client';
import { createSmtpMailer } from './mail/mailer.server';
import { startInstance } from './start';

const NOW = '2026-12-23T10:00:00';

const startOptions = async () => startInstance.getOptions();

/**
 * Calls a server function made of `schema` and `handler` through the app's global function middleware, as the framework
 * does: input validation and the handler both run inside the middleware's `next`, and reject it when they fail.
 */
async function callServerFn<S extends z.ZodType>(schema: S, handler: (data: z.output<S>) => unknown, data: unknown) {
    const { functionMiddleware = [] } = await startOptions();
    const runServerFn = async () => ({ result: await handler((await execValidator(schema, data)) as z.output<S>) });
    const run = functionMiddleware.reduceRight<() => Promise<{ result: unknown }>>(
        (next, middleware) => async () => middleware.options.server!({ next, data } as never) as never,
        runServerFn
    );
    try {
        return { result: (await run()).result, error: undefined };
    } catch (error) {
        return { result: undefined, error };
    }
}

const credentials = { identifier: 'jana', password: 'Abcdefghij12' };

describe('a server function that fails', () => {
    let consoleError: MockInstance<typeof console.error>;

    beforeEach(() => {
        consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        consoleError.mockRestore();
    });

    /** Expects the generic error, with nothing of the original on it, and returns the original from the server's log. */
    function expectGenericError(error: unknown): Error {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toBe('UNEXPECTED');
        expect((error as Error).cause).toBeUndefined();
        expect(consoleError).toHaveBeenCalledOnce();
        const logged = consoleError.mock.lastCall?.at(-1) as Error;
        expect(logged).not.toBe(error);
        expect(logged.stack).toContain(logged.message);
        return logged;
    }

    it('returns a generic error and logs the original when the database is unreachable', async () => {
        const unreachable = new PrismaClient({
            adapter: new PrismaPg({ connectionString: 'postgresql://carlog:carlog@127.0.0.1:1/carlog' })
        });

        const { error } = await callServerFn(loginSchema, () => unreachable.user.findFirst(), credentials);

        expect(expectGenericError(error)).toMatchObject({ code: 'P1001' });
    });

    it('returns a generic error and logs the original when an email cannot be sent', async () => {
        const mailer = createSmtpMailer({
            host: '127.0.0.1',
            port: 1,
            user: undefined,
            password: undefined,
            requireTls: true,
            from: 'noreply@localhost'
        });
        const deps = { mailer, registrationEnabled: true, appUrl: 'http://localhost:3000' };

        const { error } = await callServerFn(registrationStartSchema, (data) => startRegistration(deps, data, NOW), {
            email: 'jana@example.com'
        });

        expect(expectGenericError(error).message).toContain('ECONNREFUSED');
    });

    it("never returns the database's message for a NUL character in the login form", async () => {
        const { error } = await callServerFn(loginSchema, (data) => toResult(isAuthError, () => login(data, NOW)), {
            ...credentials,
            identifier: 'ja\0na'
        });

        expect(expectGenericError(error).message).toContain('0x00');
    });

    it('returns a generic error for a thrown value that is not an Error', async () => {
        const { error } = await callServerFn(loginSchema, () => Promise.reject('db.internal:5432'), credentials);

        expect(error).toEqual(new Error('UNEXPECTED'));
        expect(consoleError.mock.lastCall).toContain('db.internal:5432');
    });

    it.each(['[]', '[1]', '[{"message":"db.internal"}]', '{"message":"db.internal"}', 'null'])(
        'does not take an error whose message is %s for a validation failure',
        async (message) => {
            const { error } = await callServerFn(loginSchema, () => Promise.reject(new Error(message)), credentials);

            expect(expectGenericError(error).message).toBe(message);
        }
    );

    it('returns validation messages unchanged', async () => {
        const { error } = await callServerFn(loginSchema, () => undefined, { ...credentials, identifier: '' });

        expect(JSON.parse((error as Error).message)).toMatchObject([{ path: ['identifier'], message: 'Toto pole je povinné.' }]);
        expect(consoleError).not.toHaveBeenCalled();
    });

    it('returns domain refusals unchanged, whether returned as a result or thrown', async () => {
        const refusal = new AuthError(AuthErrorCode.INVALID_CREDENTIALS);

        const returned = await callServerFn(loginSchema, (data) => toResult(isAuthError, () => login(data, NOW)), credentials);
        const thrown = await callServerFn(loginSchema, () => Promise.reject(refusal), credentials);

        expect(returned.result).toEqual({ ok: false, error: 'INVALID_CREDENTIALS' });
        expect(thrown.error).toBe(refusal);
        expect(consoleError).not.toHaveBeenCalled();
    });

    it.each([
        ['redirect', redirect({ to: '/login' })],
        ['"not found" answer', notFound()],
        ['response', new Response(null, { status: 401 })]
    ])('lets a thrown %s through', async (_, thrown) => {
        const { error } = await callServerFn(loginSchema, () => Promise.reject(thrown), credentials);

        expect(error).toBe(thrown);
        expect(consoleError).not.toHaveBeenCalled();
    });
});

describe('cross-site request protection', () => {
    /** Runs the app's request middleware for a request with these headers; returns its refusal, or 'allowed'. */
    async function requestWith(headers: HeadersInit, handlerType: 'serverFn' | 'router' = 'serverFn', method = 'POST') {
        const { requestMiddleware = [] } = await startOptions();
        const request = new Request('http://localhost:3000/_serverFn/abc', { method, headers });
        for (const middleware of requestMiddleware) {
            const passed = {};
            const outcome: unknown = await middleware.options.server?.({ request, handlerType, next: () => passed } as never);
            if (outcome !== passed) {
                return outcome;
            }
        }
        return 'allowed';
    }

    it.each([{ 'Sec-Fetch-Site': 'cross-site' }, { Origin: 'https://evil.example.com' }, {}])(
        'refuses a server function request and an upload with headers %o with 403',
        async (headers) => {
            expect(await requestWith(headers as HeadersInit)).toMatchObject({ status: 403 });
            expect(await requestWith(headers as HeadersInit, 'serverFn', 'GET')).toMatchObject({ status: 403 });
            expect(await requestWith(headers as HeadersInit, 'router')).toMatchObject({ status: 403 });
        }
    );

    it('allows a server function request and an upload from the app itself, and a page opened from another site', async () => {
        expect(await requestWith({ 'Sec-Fetch-Site': 'same-origin' })).toBe('allowed');
        expect(await requestWith({ 'Sec-Fetch-Site': 'same-origin' }, 'router')).toBe('allowed');
        expect(await requestWith({ 'Sec-Fetch-Site': 'cross-site' }, 'router', 'GET')).toBe('allowed');
    });
});
