import { definePlugin } from 'nitro';
import { deleteUnusableVerificationLinks } from '../auth/link-token.server';
import { deleteUnusablePasswordLinks } from '../auth/password-reset.server';
import { deleteExpiredSessions } from '../auth/session.server';
import { wallClockNow } from '../wall-clock';

/** How often rows that can no longer be used are deleted, besides once when the server starts. */
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/** Each delete a run makes, with the description its failure is logged with. */
const CLEANUPS: [description: string, deleteUnusable: (now: string) => Promise<number>][] = [
    ['expired sessions', deleteExpiredSessions],
    ['used and expired email verification links', deleteUnusableVerificationLinks],
    ['used and expired password links', deleteUnusablePasswordLinks]
];

/** Runs each of CLEANUPS on its own: a failure is logged without skipping the rest, and the next run tries again. */
async function cleanUp() {
    const now = wallClockNow();
    for (const [description, deleteUnusable] of CLEANUPS) {
        try {
            await deleteUnusable(now);
        } catch (error) {
            console.error(`Could not delete ${description}`, error);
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
