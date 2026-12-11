/** Why an account operation was refused. Each code has a Slovak message under `accounts.errors` in the translations. */
export const AccountErrorCode = {
    /** The acting User is not an Admin. */
    FORBIDDEN: 'FORBIDDEN',
    USER_NOT_FOUND: 'USER_NOT_FOUND',
    /** The account is not in the state the operation needs, for example approving one that is not Pending. */
    INVALID_ACCOUNT_STATE: 'INVALID_ACCOUNT_STATE'
} as const;

export type AccountErrorCode = (typeof AccountErrorCode)[keyof typeof AccountErrorCode];

/** A typed domain error thrown by the accounts services. */
export class AccountError extends Error {
    readonly code: AccountErrorCode;

    constructor(code: AccountErrorCode) {
        super(code);
        this.name = 'AccountError';
        this.code = code;
    }
}

export function isAccountError(error: unknown): error is AccountError {
    return error instanceof AccountError;
}
