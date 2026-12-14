/** Why an operation on Categories was refused. Each code has a Slovak message under `categories.errors` in the translations. */
export const CategoriesErrorCode = {
    /** The request has no session of an Active User. */
    UNAUTHENTICATED: 'UNAUTHENTICATED',
    /** No Vehicle with that id belongs to the User: it was deleted, or it is someone else's. */
    VEHICLE_NOT_FOUND: 'VEHICLE_NOT_FOUND',
    /** No Category with that id belongs to one of the User's Vehicles: it was deleted, or it is someone else's. */
    CATEGORY_NOT_FOUND: 'CATEGORY_NOT_FOUND',
    /** The Vehicle already has a Category of that name, regardless of letter case. */
    DUPLICATE_NAME: 'DUPLICATE_NAME',
    /** The Category still has Expenses, so it cannot be deleted. */
    CATEGORY_IN_USE: 'CATEGORY_IN_USE'
} as const;

export type CategoriesErrorCode = (typeof CategoriesErrorCode)[keyof typeof CategoriesErrorCode];

/** A typed domain error thrown by the Category services. */
export class CategoriesError extends Error {
    readonly code: CategoriesErrorCode;

    constructor(code: CategoriesErrorCode) {
        super(code);
        this.name = 'CategoriesError';
        this.code = code;
    }
}

export function isCategoriesError(error: unknown): error is CategoriesError {
    return error instanceof CategoriesError;
}
