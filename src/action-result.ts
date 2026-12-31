/**
 * The outcome of a server function or an upload a page calls: its value, or the domain error code saying why it was refused. A
 * refusal may carry `details` the page needs for its message, such as the record an Odometer reading conflicts with.
 */
export type ActionResult<T, E extends string, D = never> = { ok: true; value: T } | { ok: false; error: E; details?: D };

/**
 * Runs a service call inside a server function or an upload's route, returning a domain refusal (recognised by `isRefusal`) as a result,
 * so the page can translate it. `detailsOf` picks what else the page needs to know about the refusal. Any other error
 * is let through.
 */
export async function toResult<T, R extends { code: string }, D = never>(
    isRefusal: (error: unknown) => error is R,
    action: () => Promise<T>,
    detailsOf?: (refusal: R) => D | undefined
): Promise<ActionResult<T, R['code'], D>> {
    try {
        return { ok: true, value: await action() };
    } catch (error) {
        if (isRefusal(error)) {
            const details = detailsOf?.(error);
            return details === undefined ? { ok: false, error: error.code } : { ok: false, error: error.code, details };
        }
        throw error;
    }
}
