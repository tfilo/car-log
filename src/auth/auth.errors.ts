import { DomainError } from '../domain-error';

/** Why an auth operation was refused. Each code has a Slovak message under `auth.errors` in the translations. */
export const AuthErrorCode = {
    REGISTRATION_DISABLED: 'REGISTRATION_DISABLED',
    TOKEN_INVALID: 'TOKEN_INVALID',
    TOKEN_EXPIRED: 'TOKEN_EXPIRED',
    TOKEN_USED: 'TOKEN_USED',
    USERNAME_TAKEN: 'USERNAME_TAKEN',
    EMAIL_TAKEN: 'EMAIL_TAKEN',
    INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
    TOO_MANY_FAILED_LOGINS: 'TOO_MANY_FAILED_LOGINS',
    USER_PENDING: 'USER_PENDING',
    USER_DISABLED: 'USER_DISABLED',
    RESET_TOKEN_INVALID: 'RESET_TOKEN_INVALID',
    RESET_TOKEN_EXPIRED: 'RESET_TOKEN_EXPIRED',
    RESET_TOKEN_USED: 'RESET_TOKEN_USED'
} as const;

export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];

/** A typed domain error thrown by the auth services. */
export class AuthError extends DomainError<AuthErrorCode> {}

export function isAuthError(error: unknown): error is AuthError {
    return error instanceof AuthError;
}
