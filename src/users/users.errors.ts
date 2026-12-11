/** Why an operation on Users was refused. Each code has a Slovak message under `users.errors` in the translations. */
export const UsersErrorCode = {
    /** The acting User is not an Admin. */
    FORBIDDEN: 'FORBIDDEN',
    USER_NOT_FOUND: 'USER_NOT_FOUND',
    /** The User is not in the state the operation needs, for example approving one that is not Pending. */
    INVALID_USER_STATE: 'INVALID_USER_STATE'
} as const;

export type UsersErrorCode = (typeof UsersErrorCode)[keyof typeof UsersErrorCode];

/** A typed domain error thrown by the services that manage Users. */
export class UsersError extends Error {
    readonly code: UsersErrorCode;

    constructor(code: UsersErrorCode) {
        super(code);
        this.name = 'UsersError';
        this.code = code;
    }
}

export function isUsersError(error: unknown): error is UsersError {
    return error instanceof UsersError;
}
