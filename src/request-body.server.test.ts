import { describe, expect, it } from 'vitest';
import { readBody } from './request-body.server';

/** A request whose body arrives in these chunks, without a Content-Length unless `headers` has one; `sent` counts the chunks taken. */
function requestOf(chunks: string[], headers: HeadersInit = {}) {
    const state = { sent: 0 };
    const body = new ReadableStream<Uint8Array>(
        {
            pull(controller) {
                if (state.sent === chunks.length) {
                    controller.close();
                    return;
                }
                controller.enqueue(new TextEncoder().encode(chunks[state.sent++]));
            }
        },
        { highWaterMark: 0 }
    );
    const request = new Request('http://localhost:3000/upload', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);
    return { request, state };
}

describe('readBody', () => {
    it('returns the bytes of a body of exactly the limit', async () => {
        const { request } = requestOf(['abc', 'de']);

        expect((await readBody(request, 5))?.toString()).toBe('abcde');
    });

    it('stops reading a body without Content-Length as soon as it is over the limit', async () => {
        const { request, state } = requestOf(['abc', 'def', 'ghi', 'jkl']);

        expect(await readBody(request, 5)).toBeNull();
        expect(state.sent).toBe(2);
    });

    it('refuses a Content-Length over the limit without reading the body', async () => {
        const { request, state } = requestOf(['abc', 'def'], { 'Content-Length': '6' });

        expect(await readBody(request, 5)).toBeNull();
        expect(state.sent).toBe(0);
    });

    it.each(['1', '-1', 'abc', ''])('counts the bytes when Content-Length is a wrong "%s"', async (contentLength) => {
        const { request } = requestOf(['abc', 'def'], { 'Content-Length': contentLength });

        expect(await readBody(request, 5)).toBeNull();
    });

    it('returns no bytes for a request without a body', async () => {
        expect(await readBody(new Request('http://localhost:3000/upload', { method: 'POST' }), 5)).toHaveLength(0);
    });
});
