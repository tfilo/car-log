import { createFileRoute } from '@tanstack/react-router';
import { readSessionUser } from '../auth/session-cookie.server';
import { exportBackup } from '../export/export.server';
import { wallClockNow } from '../wall-clock';

// The Export: the logged-in User's Backup, downloaded as a file. Only a session of an Active User gets it, and it holds
// only that User's own Vehicles: the route takes no parameters. Anyone else gets an empty 401. Nothing keeps a copy.
export const Route = createFileRoute('/backup-export')({
    server: {
        handlers: {
            GET: async () => {
                const user = await readSessionUser();
                if (!user) {
                    return new Response(null, { status: 401, headers: { 'Cache-Control': 'no-store' } });
                }
                const backup = await exportBackup(user);
                const date = wallClockNow().slice(0, 10);
                return new Response(JSON.stringify(backup, null, 2), {
                    headers: {
                        'Content-Type': 'application/json; charset=utf-8',
                        'Content-Disposition': `attachment; filename="car-log-backup-${date}.json"`,
                        'Cache-Control': 'no-store',
                        'X-Content-Type-Options': 'nosniff'
                    }
                });
            }
        }
    }
});
