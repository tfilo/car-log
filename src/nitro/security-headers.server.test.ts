import { H3, serve } from 'nitro/h3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setSecurityHeaders } from './security-headers.server';

const NOT_CACHED = 'private, no-store';
const PICTURE_CACHING = 'private, max-age=31536000, immutable';

describe('the security headers of a response', () => {
    // A real server, with the function where Nitro puts its `response` hook, so paths and errors arrive as they do in the app.
    const app = new H3({ onResponse: setSecurityHeaders, silent: true })
        .get('/page', () => new Response('<p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
        .get('/failing-page', () => new Response('<p>', { status: 500, headers: { 'Content-Type': 'text/html' } }))
        .get('/picture', () => new Response('x', { headers: { 'Content-Type': 'image/webp', 'Cache-Control': PICTURE_CACHING } }))
        .get('/download', () => Response.json({}, { headers: { 'Cache-Control': 'no-store' } }))
        .get('/icon', () => new Response('x', { headers: { 'Content-Type': 'image/png' } }))
        .get('/_serverFn/json', () => Response.json({}))
        .get('/_serverFn/refused', () => new Response('Forbidden', { status: 403 }))
        .get('/_serverFn/own-caching', () => Response.json({}, { headers: { 'Cache-Control': 'public, max-age=60' } }))
        .get('/_serverFn/throws', () => {
            throw new Error('Unexpected');
        });
    const server = serve(app, { port: 0, hostname: '127.0.0.1', silent: true, gracefulShutdown: false });

    beforeAll(() => server.ready());
    afterAll(() => server.close(true));

    it.each([
        ['an HTML page with a charset', '/page', 200],
        ['an HTML error page', '/failing-page', 500],
        ['a server function answer that is not HTML', '/_serverFn/json', 200],
        ['a server function under another spelling of its path', '/%5FserverFn/json', 200],
        ['a refusal of a server function', '/_serverFn/refused', 403],
        ['an error thrown by a server function', '/_serverFn/throws', 500],
        ['a server function that does not exist', '/_serverFn/missing', 404],
        ['a server function answer with caching of its own', '/_serverFn/own-caching', 200]
    ])('forbid keeping %s', async (_, path, status) => {
        const response = await fetch(new URL(path, server.url));

        expect(response.status).toBe(status);
        expect(response.headers.get('Cache-Control')).toBe(NOT_CACHED);
        expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    });

    it.each([
        ['a Vehicle picture', '/picture', PICTURE_CACHING],
        ['a download', '/download', 'no-store'],
        ['a response without any', '/icon', null],
        ['a path that only mentions server functions', '/icon?from=/_serverFn/', null]
    ])('leave the caching of %s as it is', async (_, path, cacheControl) => {
        const response = await fetch(new URL(path, server.url));

        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe(cacheControl);
        expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    });
});
