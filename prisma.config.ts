import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// The Prisma CLI does not read .env on its own. In containers the variables come from the environment.
if (existsSync('.env')) {
    process.loadEnvFile('.env');
}

export default defineConfig({
    schema: 'prisma/schema.prisma',
    migrations: {
        path: 'prisma/migrations'
    },
    datasource: {
        // Not `env('DATABASE_URL')`: that throws when the variable is missing, and `prisma generate`
        // (run by build, dev, typecheck and the Vitest global setup) loads this config but needs no database.
        url: process.env.DATABASE_URL
    }
});
