-- Runs once, when the data volume is first created.
-- Vitest and Playwright each get their own database, so both suites can run at the same time.
CREATE DATABASE carlog_test OWNER carlog;
CREATE DATABASE carlog_e2e OWNER carlog;
