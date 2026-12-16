import type { PrismaClient } from './generated/prisma/client';

/** Whether the app can serve Users: true when the database answers a trivial query, false on any failure. */
export async function checkHealth(client: PrismaClient): Promise<boolean> {
    try {
        await client.$queryRaw`SELECT 1`;
        return true;
    } catch (error) {
        console.error('Health check: the database did not answer', error);
        return false;
    }
}
