import { definePlugin } from 'nitro';
import { deleteExpiredSessions } from '../auth/session.server';
import { wallClockNow } from '../wall-clock';

/** How often rows that can no longer be used are deleted, besides once when the server starts. */
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/** Deletes expired sessions. A failure is logged and the next run tries again. */
async function cleanUp() {
    try {
        await deleteExpiredSessions(wallClockNow());
    } catch (error) {
        console.error('Could not delete expired sessions', error);
    }
}

// The cleanup runs inside the app's server, on start and then every CLEANUP_INTERVAL_MS, so production needs no separate job.
// Each delete only matches rows that are already unusable, so overlapping runs (several app instances) are safe.
export default definePlugin((nitroApp) => {
    void cleanUp();
    const timer = setInterval(() => void cleanUp(), CLEANUP_INTERVAL_MS);
    // A pending cleanup must not keep the process alive, and the timer stops with the server.
    timer.unref();
    nitroApp.hooks.hook('close', () => clearInterval(timer));
});
