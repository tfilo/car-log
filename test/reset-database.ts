import type { PrismaClient } from '../src/generated/prisma/client';

/** Empties every application table, keeping the migration history. */
export async function resetDatabase(db: PrismaClient) {
    const tables = await db.$queryRaw<{ tablename: string }[]>`
        SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
    if (tables.length === 0) {
        return;
    }
    const tableList = tables.map(({ tablename }) => `"public"."${tablename}"`).join(', ');
    await db.$executeRawUnsafe(`TRUNCATE TABLE ${tableList} RESTART IDENTITY CASCADE`);
}
