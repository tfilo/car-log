/** Why an auth operation was refused. Each code has a Slovak message under `auth.errors` in the translations. */
export const AuthErrorCode = {
    REGISTRATION_DISABLED: 'REGISTRATION_DISABLED',
    TOKEN_INVALID: 'TOKEN_INVALID',
    TOKEN_EXPIRED: 'TOKEN_EXPIRED',
    TOKEN_USED: 'TOKEN_USED',
    USERNAME_TAKEN: 'USERNAME_TAKEN',
    EMAIL_TAKEN: 'EMAIL_TAKEN',
    INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
    ACCOUNT_PENDING: 'ACCOUNT_PENDING',
    ACCOUNT_DISABLED: 'ACCOUNT_DISABLED'
} as const;

export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];

/** A typed domain error thrown by the auth services. */
export class AuthError extends Error {
    readonly code: AuthErrorCode;

    constructor(code: AuthErrorCode) {
        super(code);
        this.name = 'AuthError';
        this.code = code;
    }
}

export function isAuthError(error: unknown): error is AuthError {
    return error instanceof AuthError;
}
