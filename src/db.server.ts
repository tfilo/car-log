import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';
import { getEnv } from './config/env.server';

/** The app's single Prisma client, connected through the PostgreSQL driver adapter. */
export const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: getEnv().databaseUrl })
});
