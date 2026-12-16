import { PrismaPg } from '@prisma/adapter-pg';
import { describe, expect, it } from 'vitest';
import { db } from './db.server';
import { PrismaClient } from './generated/prisma/client';
import { checkHealth } from './health.server';

describe('checkHealth', () => {
    it('reports healthy when the database answers', async () => {
        await expect(checkHealth(db)).resolves.toBe(true);
    });

    it('reports unhealthy when the database cannot be reached', async () => {
        // Port 1 on localhost has nothing listening, so every connection is refused at once.
        const unreachable = new PrismaClient({
            adapter: new PrismaPg({ connectionString: 'postgresql://carlog:carlog@127.0.0.1:1/carlog', connectionTimeoutMillis: 2000 })
        });
        try {
            await expect(checkHealth(unreachable)).resolves.toBe(false);
        } finally {
            await unreachable.$disconnect();
        }
    });
});
