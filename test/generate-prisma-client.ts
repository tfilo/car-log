import { execFileSync } from 'node:child_process';

/** Regenerates the Prisma client from the schema. Needs no database: prisma.config.ts tolerates a missing DATABASE_URL. */
export function generatePrismaClient() {
    execFileSync('npx', ['prisma', 'generate'], { stdio: 'pipe' });
}
