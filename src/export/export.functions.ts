// The server function behind the Backup sections of the Profile page. Its body runs only on the server.
import { createServerFn } from '@tanstack/react-start';
import { readSessionUser } from '../auth/session-cookie.server';
import { getEnv } from '../config/env.server';
import { hasVehiclesToExport } from './export.server';

/** What the Profile page's Export and Import need: whether there is anything to export, and the largest file the Import reads. */
export type BackupOverview = { hasVehicles: boolean; maxMegabytes: number };

export const backupOverviewFn = createServerFn({ method: 'GET' }).handler(async (): Promise<BackupOverview> => {
    const user = await readSessionUser();
    return { hasVehicles: user ? await hasVehiclesToExport(user) : false, maxMegabytes: getEnv().backupMaxMegabytes };
});
