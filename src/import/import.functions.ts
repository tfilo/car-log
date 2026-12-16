// The server function of the Import on the Profile page. It resolves the session, calls the Import service with the
// current wall-clock time, and turns a refused Import into an error code, with the file's problems, that the page
// shows. Its body runs only on the server.
import { createServerFn } from '@tanstack/react-start';
import { toResult, type ActionResult } from '../action-result';
import { readSessionUser } from '../auth/session-cookie.server';
import { wallClockNow } from '../wall-clock';
import type { ImportIssue } from './import-check';
import { ImportError, ImportErrorCode, isImportError } from './import.errors';
import { importRequestSchema } from './import.schema';
import { importRefuelingLog, type ImportSummary } from './import.server';

/** The outcome of an Import: what it added, or why it was refused, with every problem of a refused file. */
export type ImportResult = ActionResult<ImportSummary, ImportErrorCode, ImportIssue[]>;

export const importRefuelingLogFn = createServerFn({ method: 'POST' })
    .validator(importRequestSchema)
    .handler(({ data }): Promise<ImportResult> =>
        toResult(
            isImportError,
            async () => {
                const user = await readSessionUser();
                if (!user) {
                    throw new ImportError(ImportErrorCode.UNAUTHENTICATED);
                }
                return importRefuelingLog(user, data.content, wallClockNow());
            },
            (refusal) => (refusal.issues.length > 0 ? refusal.issues : undefined)
        )
    );
