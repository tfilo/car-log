import { execFileSync } from 'node:child_process';
import type { TestProject } from 'vitest/node';

/** Brings the test database up to the latest migration once, before any test file runs. */
export default function setup(project: TestProject) {
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
        env: { ...process.env, DATABASE_URL: project.config.env.DATABASE_URL },
        stdio: 'pipe'
    });
}
