import { definePlugin } from 'nitro';
import { deleteLongExpiredVerificationLinks } from '../auth/link-token.server';
import { deleteExpiredLoginLimits } from '../auth/login-limit.server';
import { deleteLongExpiredPasswordLinks } from '../auth/password-reset.server';
import { deleteExpiredSessions } from '../auth/session.server';
import { wallClockNow } from '../wall-clock';

/** How often the cleanup runs, besides once when the server starts. */
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/** Each delete a run makes, with the description its failure is logged with. */
const CLEANUPS: [description: string, deleteRows: (now: string) => Promise<number>][] = [
    ['expired sessions', deleteExpiredSessions],
    ['long-expired email verification links', deleteLongExpiredVerificationLinks],
    ['long-expired password links', deleteLongExpiredPasswordLinks],
    ['expired counts of failed logins', deleteExpiredLoginLimits]
];

/** Runs each of CLEANUPS on its own: a failure is logged without skipping the rest, and the next run tries again. */
async function cleanUp() {
    const now = wallClockNow();
    for (const [description, deleteRows] of CLEANUPS) {
        try {
            await deleteRows(now);
        } catch (error) {
            console.error(`Could not delete ${description}`, error);
        }
    }
}

// The cleanup runs inside the app's server, on start and then every CLEANUP_INTERVAL_MS, so production needs no separate job.
// Each delete only matches rows that can no longer be used, so overlapping runs (several app instances) are safe.
export default definePlugin((nitroApp) => {
    void cleanUp();
    const timer = setInterval(() => void cleanUp(), CLEANUP_INTERVAL_MS);
    // A pending cleanup must not keep the process alive, and the timer stops with the server.
    timer.unref();
    nitroApp.hooks.hook('close', () => clearInterval(timer));
});
