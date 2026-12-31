// For ArrayBuffer.transfer, which Node.js has but the compiler's target does not.
/// <reference lib="es2024.arraybuffer" />
import { Worker } from 'node:worker_threads';
import heicWorkerSource from './heic-worker?worker-source';

/** The RGBA pixels of a decoded photo, 4 bytes each, with its rotation and mirroring applied. */
export type Pixels = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> };

/** What the worker answers: the pixels, or why the photo cannot be read. */
export type HeicWorkerAnswer = { pixels: Pixels } | { unreadable: string };

/** The photo itself is broken. Any other error means that decoding failed, although the photo may be fine. */
export class UnreadableHeicError extends Error {}

/** How long one photo may take to decode. At 64 megapixels it takes about 3 seconds, or more on a busy server. */
const TIME_LIMIT_MS = 30_000;

/** Decodes a photo in a worker of its own. The worker has ended, and its memory is free, when this settles. */
async function decodeInWorker(source: string, timeLimitMs: number, photo: Uint8Array): Promise<Pixels> {
    const worker = new Worker(source, { eval: true, workerData: photo });
    let timer: NodeJS.Timeout | undefined;
    try {
        const answer = await new Promise<HeicWorkerAnswer>((resolve, reject) => {
            worker.once('message', resolve);
            worker.once('error', (cause) => reject(new Error('The worker decoding a HEIC photo failed', { cause })));
            worker.once('exit', (code) => reject(new Error(`The worker decoding a HEIC photo ended with code ${code} and no answer`)));
            timer = setTimeout(() => reject(new Error(`Decoding a HEIC photo took longer than ${timeLimitMs} ms`)), timeLimitMs);
        });
        if ('unreadable' in answer) {
            throw new UnreadableHeicError(answer.unreadable);
        }
        return answer.pixels;
    } finally {
        clearTimeout(timer);
        await worker.terminate();
    }
}

/** A decoder of HEIC photos with a queue of its own. The app has one, `withHeicPixels`; tests make others. */
export function createHeicDecoder(source: string, timeLimitMs: number) {
    let last: Promise<unknown> = Promise.resolve();

    return function withPixels<T>(photo: Uint8Array, handle: (pixels: Pixels) => Promise<T>): Promise<T> {
        const result = last.then(async () => {
            const pixels = await decodeInWorker(source, timeLimitMs, photo);
            const handled = await handle(pixels);
            // Frees the pixels now. Garbage collection may leave those of several photos in memory. Not after a failure:
            // sharp may then still be reading them for another size.
            pixels.data.buffer.transfer(0);
            return handled;
        });
        // The next photo waits for this one however it ends, without keeping its result in memory.
        last = result.then(
            () => undefined,
            () => undefined
        );
        return result;
    };
}

/**
 * Decodes a HEIC photo in a worker thread, so that the server keeps answering, and gives its pixels to `handle`. The
 * whole app handles one photo at a time, because the pixels of a large one take 256 MB (ADR 0003); they are gone once
 * `handle` resolves. Rejects with UnreadableHeicError when the photo is broken, and with another error when the worker
 * crashed or took too long.
 */
export const withHeicPixels = createHeicDecoder(heicWorkerSource, TIME_LIMIT_MS);
