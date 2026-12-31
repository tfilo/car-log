import { createFileRoute } from '@tanstack/react-router';
import { toResult } from '../action-result';
import { readSessionUser } from '../auth/session-cookie.server';
import { ImportError, ImportErrorCode, isImportError } from '../import/import.errors';
import { importBackup, readBackup, type ImportResult } from '../import/import.server';
import { uploadResponse } from '../upload';
import { wallClockNow } from '../wall-clock';

// The Import: the request's body is the Backup file. It is a route, not a server function, so that the session is checked
// before the body is read, and so that it has a limit of its own (src/upload.ts).
export const Route = createFileRoute('/backup-import')({
    server: {
        handlers: {
            POST: async ({ request }) => {
                const result: ImportResult = await toResult(
                    isImportError,
                    async () => {
                        const user = await readSessionUser();
                        if (!user) {
                            throw new ImportError(ImportErrorCode.UNAUTHENTICATED);
                        }
                        return importBackup(user, await readBackup(request), wallClockNow());
                    },
                    (refusal) => (refusal.issues.length > 0 ? refusal.issues : undefined)
                );
                return uploadResponse(result);
            }
        }
    }
});
