import type { OdometerRecord } from '../odometer/odometer-record';

/** Why an operation on Expenses was refused. Each code has a Slovak message under `expenses.errors` in the translations. */
export const ExpensesErrorCode = {
    /** The request has no session of an Active User. */
    UNAUTHENTICATED: 'UNAUTHENTICATED',
    /** No Vehicle with that id belongs to the User: it was deleted, or it is someone else's. */
    VEHICLE_NOT_FOUND: 'VEHICLE_NOT_FOUND',
    /** No Expense with that id belongs to one of the User's Vehicles: it was deleted, or it is someone else's. */
    EXPENSE_NOT_FOUND: 'EXPENSE_NOT_FOUND',
    /** The Category is not one of the Expense's Vehicle's: it was deleted, or it belongs to another Vehicle. */
    CATEGORY_NOT_FOUND: 'CATEGORY_NOT_FOUND',
    /** The Expense has no Odometer reading, but its Category has a distance Service interval, which counts from one. */
    ODOMETER_REQUIRED: 'ODOMETER_REQUIRED',
    /** The Odometer reading is lower than an earlier record's; the error's `conflict` names that record. */
    ODOMETER_TOO_LOW: 'ODOMETER_TOO_LOW',
    /** The Odometer reading is higher than a later record's; the error's `conflict` names that record. */
    ODOMETER_TOO_HIGH: 'ODOMETER_TOO_HIGH'
} as const;

export type ExpensesErrorCode = (typeof ExpensesErrorCode)[keyof typeof ExpensesErrorCode];

/** A typed domain error thrown by the Expense services. An odometer refusal names the record it conflicts with. */
export class ExpensesError extends Error {
    readonly code: ExpensesErrorCode;
    readonly conflict: OdometerRecord | undefined;

    constructor(code: ExpensesErrorCode, conflict?: OdometerRecord) {
        super(code);
        this.name = 'ExpensesError';
        this.code = code;
        this.conflict = conflict;
    }
}

export function isExpensesError(error: unknown): error is ExpensesError {
    return error instanceof ExpensesError;
}
