// Runs in a worker thread that heic-decoder.server.ts starts for one HEIC photo, given as the worker's data. It is
// bundled as CommonJS (scripts/worker-source.ts), so it cannot use top-level await.
import { parentPort, workerData } from 'node:worker_threads';
import decode from 'heic-decode';
import type { HeicWorkerAnswer } from './heic-decoder.server';

/** Whether there was no memory left for the pixels, which says nothing about the photo. */
function isOutOfMemory(error: unknown): boolean {
    return error instanceof RangeError && error.message.includes('allocation failed');
}

async function answer(): Promise<void> {
    try {
        const pixels = await decode({ buffer: workerData as Uint8Array });
        // Moved, not copied: the pixels take up to 256 MB.
        parentPort!.postMessage({ pixels } satisfies HeicWorkerAnswer, [pixels.data.buffer]);
    } catch (error) {
        if (isOutOfMemory(error)) {
            throw error;
        }
        parentPort!.postMessage({ unreadable: String(error) } satisfies HeicWorkerAnswer);
    }
}

void answer();
