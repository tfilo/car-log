import pg from 'pg';
import { e2eEnv } from '../playwright.config';

/** Empties every application table of the e2e database, so a test starts with no accounts. */
export async function resetDatabase(): Promise<void> {
    const client = new pg.Client({ connectionString: e2eEnv.DATABASE_URL });
    await client.connect();
    try {
        const { rows } = await client.query<{ tablename: string }>(
            `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`
        );
        if (rows.length > 0) {
            const tableList = rows.map(({ tablename }) => `"public"."${tablename}"`).join(', ');
            await client.query(`TRUNCATE TABLE ${tableList} RESTART IDENTITY CASCADE`);
        }
    } finally {
        await client.end();
    }
}
