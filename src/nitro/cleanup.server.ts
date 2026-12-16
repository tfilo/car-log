import { definePlugin } from 'nitro';
import { deleteUnusableVerificationLinks } from '../auth/link-token.server';
import { deleteExpiredSessions } from '../auth/session.server';
import { wallClockNow } from '../wall-clock';

/** How often rows that can no longer be used are deleted, besides once when the server starts. */
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/** What each run deletes, by what the log calls it. */
const CLEANUPS: [what: string, deleteUnusable: (now: string) => Promise<number>][] = [
    ['expired sessions', deleteExpiredSessions],
    ['used and expired email verification links', deleteUnusableVerificationLinks]
];

/**
 * Deletes expired sessions, and used and expired email verification links. Each one runs on its own, so a failure is
 * logged without skipping the rest, and the next run tries again.
 */
async function cleanUp() {
    const now = wallClockNow();
    for (const [what, deleteUnusable] of CLEANUPS) {
        try {
            await deleteUnusable(now);
        } catch (error) {
            console.error(`Could not delete ${what}`, error);
        }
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
