import { existsSync } from 'node:fs';
import { defineConfig, env } from 'prisma/config';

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
        // (run by build, test and dev) loads this config but needs no database.
        url: env('DATABASE_URL')
    }
});
