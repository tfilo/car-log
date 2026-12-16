import type { ImportIssue } from './import-check';

/** Why an Import was refused. Each code has a Slovak message under `import.errors` in the translations. */
export const ImportErrorCode = {
    /** The request has no session of an Active User. */
    UNAUTHENTICATED: 'UNAUTHENTICATED',
    /** The file breaks a rule; its `issues` say where and how. Nothing was imported. */
    INVALID_FILE: 'INVALID_FILE'
} as const;

export type ImportErrorCode = (typeof ImportErrorCode)[keyof typeof ImportErrorCode];

/** A typed domain error thrown by the Import service. */
export class ImportError extends Error {
    readonly code: ImportErrorCode;
    /** Every problem of a refused file, in the order of the file; empty for any other refusal. */
    readonly issues: ImportIssue[];

    constructor(code: ImportErrorCode, issues: ImportIssue[] = []) {
        super(code);
        this.name = 'ImportError';
        this.code = code;
        this.issues = issues;
    }
}

export function isImportError(error: unknown): error is ImportError {
    return error instanceof ImportError;
}
