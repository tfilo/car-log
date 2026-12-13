// Creates Prisma migrations and checks them against the schema, with no prompts, so agents can run it too.
//   node scripts/migrations.ts create <name>   (npm run db:migration -- <name>)
//   node scripts/migrations.ts check           (npm run db:check)
//   node scripts/migrations.ts shadow          (before `prisma migrate dev` in npm run db:migrate)
// Comparing `prisma/migrations` with `prisma/schema.prisma` needs the shadow database from prisma.config.ts;
// every command first creates it when it is missing.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
// Also loads .env, as the Prisma CLI does.
import prismaConfig from '../prisma.config.ts';

const prismaCli = path.join('node_modules', '.bin', 'prisma');
const migrationsPath = prismaConfig.migrations?.path ?? 'prisma/migrations';
const schemaPath = prismaConfig.schema ?? 'prisma/schema.prisma';
const shadowDatabaseUrl = prismaConfig.datasource?.shadowDatabaseUrl;

/** Prints `message` on stderr and exits with `code`: 1 for an error, 2 for a difference, as `prisma migrate diff --exit-code` does. */
function fail(message: string, code: 1 | 2 = 1): never {
    console.error(message);
    process.exit(code);
}

/**
 * Makes sure the shadow database exists. A `postgres-data` volume made before it was added to the
 * init script has none, so this creates it rather than asking for `docker compose down -v`.
 */
async function ensureShadowDatabase(url: string) {
    const client = new pg.Client({ connectionString: url });
    try {
        await client.connect();
        return;
    } catch (error) {
        // 3D000: the database does not exist. Anything else (the server is down, a wrong password) is not ours to fix.
        if ((error as { code?: string }).code !== '3D000') {
            fail(
                `Cannot connect to the shadow database ${redact(url)}: ${errorText(error)}\nStart the services with \`npm run services:up\`.`
            );
        }
    } finally {
        await client.end().catch(() => {});
    }

    const shadowUrl = new URL(url);
    const name = decodeURIComponent(shadowUrl.pathname.slice(1));
    const maintenanceUrl = new URL(url);
    maintenanceUrl.pathname = '/postgres';
    const maintenance = new pg.Client({ connectionString: maintenanceUrl.toString() });
    try {
        await maintenance.connect();
        await maintenance.query(`CREATE DATABASE ${pg.escapeIdentifier(name)}`);
        console.error(`Created the shadow database ${name}.`);
    } catch (error) {
        fail(
            `The shadow database ${name} does not exist and could not be created: ${errorText(error)}\n` +
                `Create it with \`docker compose exec postgres createdb -U ${decodeURIComponent(shadowUrl.username) || 'carlog'} ${name}\`, or set SHADOW_DATABASE_URL.`
        );
    } finally {
        await maintenance.end().catch(() => {});
    }
}

/** The error's message, or its code when it has none (a refused connection is an AggregateError with an empty message). */
function errorText(error: unknown) {
    const { message, code } = error as { message?: string; code?: string };
    return message || code || String(error);
}

/** The URL without its password, for messages. */
function redact(url: string) {
    const parsed = new URL(url);
    if (parsed.password) {
        parsed.password = '***';
    }
    return parsed.toString();
}

/** The SQL that turns the database built by the migrations into the schema, or '' when they match. */
function missingSql() {
    const result = spawnSync(
        prismaCli,
        ['migrate', 'diff', '--from-migrations', migrationsPath, '--to-schema', schemaPath, '--script', '--exit-code'],
        {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe']
        }
    );
    if (result.status === 0) {
        return '';
    }
    if (result.status === 2) {
        return result.stdout;
    }
    fail(`prisma migrate diff failed:\n${result.stderr}${result.stdout}${result.error?.message ?? ''}`);
}

/** The current UTC time as `YYYYMMDDHHMMSS`, the prefix of every migration folder. */
function timestamp(now = new Date()) {
    return now.toISOString().replace(/\D/g, '').slice(0, 14);
}

async function create(name: string | undefined) {
    if (!name || !/^[a-z0-9]+(_[a-z0-9]+)*$/.test(name)) {
        fail('Usage: npm run db:migration -- <name>\nThe name is snake_case, for example `vehicle_picture`.');
    }
    const sql = missingSql();
    if (!sql) {
        fail(`The migrations already match ${schemaPath}. Change the schema first; no migration was written.`);
    }

    const folder = path.join(migrationsPath, `${timestamp()}_${name}`);
    if (existsSync(folder)) {
        fail(`${folder} already exists.`);
    }
    mkdirSync(folder);
    writeFileSync(path.join(folder, 'migration.sql'), sql);
    console.log(`Wrote ${path.join(folder, 'migration.sql')}:\n\n${sql}`);

    if (!prismaConfig.datasource?.url) {
        console.log('DATABASE_URL is not set, so it was not applied. Apply it with `npm run db:deploy`.');
        return;
    }
    console.log('Applying it to the development database (DATABASE_URL):');
    const deploy = spawnSync(prismaCli, ['migrate', 'deploy'], { stdio: 'inherit' });
    if (deploy.status !== 0) {
        fail(`The migration was written but not applied. Fix the problem above, then run \`npm run db:deploy\`.`);
    }
}

function check() {
    const sql = missingSql();
    if (sql) {
        fail(
            `${schemaPath} and ${migrationsPath} differ. Create the missing migration with ` +
                '`npm run db:migration -- <name>`. The migrations lack this SQL:\n\n' +
                sql,
            2
        );
    }
    console.log(`The migrations match ${schemaPath}.`);
}

const commands = new Map<string, (name?: string) => void | Promise<void>>([
    ['create', create],
    ['check', check],
    // Only the shadow database: `prisma migrate dev` uses it too once prisma.config.ts names it.
    ['shadow', () => {}]
]);

const [command = '', name] = process.argv.slice(2);
const run = commands.get(command);
if (!run) {
    fail('Usage: node scripts/migrations.ts create <name> | check | shadow');
}
if (!shadowDatabaseUrl) {
    fail('Set datasource.shadowDatabaseUrl in prisma.config.ts.');
}
await ensureShadowDatabase(shadowDatabaseUrl);
await run(name);
