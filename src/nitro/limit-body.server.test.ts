import { request, type OutgoingHttpHeaders } from 'node:http';
import { H3, serve } from 'nitro/h3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import limitBody from './limit-body.server';

const ONE_MB = 1024 * 1024;
const FORM = 'application/x-www-form-urlencoded';

describe('the limit on request bodies', () => {
    // A real server, so a chunked request arrives as one: without Content-Length.
    const app = new H3().use(limitBody).all('/**', async (event) => String((await event.req.arrayBuffer()).byteLength));
    const server = serve(app, { port: 0, hostname: '127.0.0.1', silent: true, gracefulShutdown: false });

    beforeAll(() => server.ready());
    afterAll(() => server.close(true));

    /** Sends a body of `size` bytes and returns the answer. Without `Content-Length` in `headers` it is sent chunked. */
    function post(path: string, size: number, headers: OutgoingHttpHeaders): Promise<{ status?: number; text: string }> {
        return new Promise((resolve, reject) => {
            const sent = request(new URL(path, server.url), { method: 'POST', headers }, (response) => {
                let text = '';
                response.setEncoding('utf8');
                response.on('data', (chunk: string) => (text += chunk));
                response.on('end', () => resolve({ status: response.statusCode, text }));
            });
            sent.on('error', reject);
            sent.write(Buffer.alloc(size, 'a'));
            sent.end();
        });
    }

    describe.each([
        ['with Content-Length', (size: number) => ({ 'Content-Length': size })],
        ['chunked', () => ({ 'Transfer-Encoding': 'chunked' })]
    ])('of a request sent %s', (_, framing) => {
        it.each(['application/json', 'multipart/form-data; boundary=x', FORM])('refuses more than 1 MB of %s with 413', async (type) => {
            const headers = { ...framing(ONE_MB + 1), 'Content-Type': type };

            expect(await post('/_serverFn/abc', ONE_MB + 1, headers)).toMatchObject({ status: 413 });
        });

        it('lets exactly 1 MB through', async () => {
            expect(await post('/_serverFn/abc', ONE_MB, framing(ONE_MB))).toEqual({ status: 200, text: String(ONE_MB) });
        });

        it.each(['/login', '/backup-import/', '/vehicle-picture-upload/x', '/_serverFn/backup-import'])('covers %s too', async (path) => {
            expect(await post(path, ONE_MB + 1, framing(ONE_MB + 1))).toMatchObject({ status: 413 });
        });

        it.each(['/backup-import', '/vehicle-picture-upload?vehicleId=abc'])('leaves %s to its own limit', async (path) => {
            expect(await post(path, ONE_MB + 1, framing(ONE_MB + 1))).toEqual({ status: 200, text: String(ONE_MB + 1) });
        });
    });
});
