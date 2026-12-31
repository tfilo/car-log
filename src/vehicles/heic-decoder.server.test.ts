import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createHeicDecoder, UnreadableHeicError, withHeicPixels, type Pixels } from './heic-decoder.server';

function fixture(name: string): Promise<Buffer> {
    return readFile(join(import.meta.dirname, '../../test/fixtures', name));
}

const sizeOf = async ({ width, height, data }: Pixels) => ({ width, height, bytes: data.length });

/** A worker that behaves as the first byte of its photo says, and otherwise answers with one pixel of that value. */
const FAKE_WORKER = `
    const { parentPort, workerData } = require('node:worker_threads');
    const kind = String.fromCharCode(workerData[0]);
    if (kind === 'c') throw new Error('crashed');
    if (kind === 'e') process.exit(3);
    if (kind === 'l') for (;;);
    if (kind === 'm') { const all = []; for (;;) all.push(new Array(1e6).fill(all.length)); }
    parentPort.postMessage({ pixels: { width: 1, height: 1, data: new Uint8ClampedArray([workerData[0], 0, 0, 255]) } });
`;

describe('withHeicPixels', () => {
    it('gives the upright pixels of a HEIC photo', async () => {
        expect(await withHeicPixels(await fixture('vehicle.heic'), sizeOf)).toEqual({ width: 200, height: 400, bytes: 200 * 400 * 4 });
    });

    it('says that a broken photo cannot be read, and decodes the next one', async () => {
        const photo = await fixture('vehicle.heic');

        await expect(withHeicPixels(photo.subarray(0, photo.length / 2), sizeOf)).rejects.toBeInstanceOf(UnreadableHeicError);
        expect(await withHeicPixels(photo, sizeOf)).toMatchObject({ width: 200 });
    });

    it('frees the pixels once they have been used', async () => {
        const pixels = await withHeicPixels(await fixture('vehicle.heic'), async (decoded) => decoded);

        expect(pixels.data).toHaveLength(0);
    });

    it('leaves the main thread free while it decodes a large photo', async () => {
        const photo = await fixture('over-64-megapixels.heic');
        let last = performance.now();
        let longestPause = 0;
        const timer = setInterval(() => {
            longestPause = Math.max(longestPause, performance.now() - last);
            last = performance.now();
        }, 5);

        const size = await withHeicPixels(photo, sizeOf);
        clearInterval(timer);

        expect(size).toMatchObject({ width: 8001, height: 8000 });
        // Decoding takes most of a second or longer; on the main thread, all of it would be one pause.
        expect(Math.max(longestPause, performance.now() - last)).toBeLessThan(300);
    });
});

describe('the queue', () => {
    it('starts a photo only when the one before has been used', async () => {
        const withPixels = createHeicDecoder(FAKE_WORKER, 10_000);
        const events: string[] = [];
        const use = async ({ data }: Pixels) => {
            const name = String.fromCharCode(data[0]);
            events.push(`${name} decoded`);
            await new Promise((resolve) => setTimeout(resolve, 100));
            events.push(`${name} used`);
        };

        await Promise.all(['x', 'y', 'z'].map((name) => withPixels(Buffer.from(name), use)));

        expect(events).toEqual(['x decoded', 'x used', 'y decoded', 'y used', 'z decoded', 'z used']);
    });

    it('goes on when a photo could not be used', async () => {
        const withPixels = createHeicDecoder(FAKE_WORKER, 10_000);

        const failed = withPixels(Buffer.from('x'), async () => Promise.reject(new Error('disk full')));
        const next = withPixels(Buffer.from('y'), sizeOf);

        await expect(failed).rejects.toThrow('disk full');
        expect(await next).toMatchObject({ width: 1 });
    });

    it('does not count the time a photo waits towards its time limit', async () => {
        const withPixels = createHeicDecoder(FAKE_WORKER, 1000);

        const slow = withPixels(Buffer.from('x'), () => new Promise((resolve) => setTimeout(resolve, 1500)));
        const waiting = withPixels(Buffer.from('y'), sizeOf);

        await slow;
        expect(await waiting).toMatchObject({ width: 1 });
    });
});

describe('a worker that fails', () => {
    it.each([
        ['crashes', 'c', { message: 'The worker decoding a HEIC photo failed', cause: { message: 'crashed' } }],
        ['ends without an answer', 'e', { message: 'The worker decoding a HEIC photo ended with code 3 and no answer' }],
        ['reaches its memory limit', 'm', { cause: { code: 'ERR_WORKER_OUT_OF_MEMORY' } }],
        ['exceeds the time limit', 'l', { message: 'Decoding a HEIC photo took longer than 10000 ms' }]
    ])('fails only its own photo when it %s', { timeout: 60_000 }, async (_, kind, error) => {
        const withPixels = createHeicDecoder(FAKE_WORKER, 10_000);

        const failed = withPixels(Buffer.from(kind), sizeOf);
        const next = withPixels(Buffer.from('x'), sizeOf);

        await expect(failed).rejects.toMatchObject(error);
        await expect(failed).rejects.not.toBeInstanceOf(UnreadableHeicError);
        expect(await next).toMatchObject({ width: 1 });
    });
});
