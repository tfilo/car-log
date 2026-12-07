import { execFileSync } from 'node:child_process';

/** Applies every pending Prisma migration to the database at `databaseUrl`. */
export function migrateDatabase(databaseUrl: string) {
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: 'pipe'
    });
}
