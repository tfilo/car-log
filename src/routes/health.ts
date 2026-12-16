import { createFileRoute } from '@tanstack/react-router';
import { db } from '../db.server';
import { checkHealth } from '../health.server';

// The container health check (docker/app/healthcheck.js): 200 once the app can serve Users, which needs the
// database, and 503 otherwise. Open to anyone, and it says nothing more than whether the app is ready.
export const Route = createFileRoute('/health')({
    server: {
        handlers: {
            GET: async () => {
                const healthy = await checkHealth(db);
                return new Response(healthy ? 'ok' : 'unavailable', {
                    status: healthy ? 200 : 503,
                    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
                });
            }
        }
    }
});
