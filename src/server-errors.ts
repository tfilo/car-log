import { createMiddleware } from '@tanstack/react-start';
import { isNotFound, isRedirect } from '@tanstack/react-router';
import { z } from 'zod';
import { DomainError } from './domain-error';
import { UNEXPECTED } from './run-action';

/** What the framework throws for input a server function's schema refuses: an Error whose message is the issues as JSON. */
const validationIssuesSchema = z
    .array(z.looseObject({ code: z.string(), path: z.array(z.union([z.string(), z.number()])), message: z.string() }))
    .min(1);

function isValidationFailure(error: unknown): boolean {
    if (!(error instanceof Error)) {
        return false;
    }
    try {
        return validationIssuesSchema.safeParse(JSON.parse(error.message)).success;
    } catch {
        return false;
    }
}

/** Whether a thrown value was meant for the visitor: a refusal the app words itself, a redirect, "not found" or a whole response. */
function isMeantForVisitor(error: unknown): boolean {
    return (
        error instanceof DomainError || error instanceof Response || isRedirect(error) || isNotFound(error) || isValidationFailure(error)
    );
}

/**
 * Wraps every server function, called from the browser or while a page is rendered on the server. An unexpected failure
 * is logged here in full, and the visitor gets a generic error instead: the original's message may name the database,
 * the mail server or a query.
 */
export const genericErrorMiddleware = createMiddleware({ type: 'function' }).server(async ({ next }) => {
    try {
        return await next();
    } catch (error) {
        if (isMeantForVisitor(error)) {
            throw error;
        }
        console.error('A server function failed unexpectedly', error);
        // No `cause`: the original must not travel with the error that is sent.
        // eslint-disable-next-line preserve-caught-error
        throw new Error(UNEXPECTED);
    }
});
