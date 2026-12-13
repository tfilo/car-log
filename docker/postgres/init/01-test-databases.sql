-- Runs once, when the data volume is first created.
-- Vitest and Playwright each get their own database, so both suites can run at the same time.
CREATE DATABASE carlog_test OWNER carlog;
CREATE DATABASE carlog_e2e OWNER carlog;
-- Prisma's shadow database: `npm run db:migration` and `npm run db:check` replay the migrations into it,
-- and Prisma empties it on each run. On an older volume those commands create it themselves.
CREATE DATABASE carlog_shadow OWNER carlog;
