import { execFileSync } from 'node:child_process';
import { e2eEnv } from '../playwright.config';

/** Brings the e2e database up to the latest migration before the suite runs. */
export default function globalSetup() {
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
        env: { ...process.env, DATABASE_URL: e2eEnv.DATABASE_URL },
        stdio: 'pipe'
    });
}
