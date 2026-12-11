/** The outcome of a server function a page calls: its value, or the domain error code saying why it was refused. */
export type ActionResult<T, E extends string> = { ok: true; value: T } | { ok: false; error: E };

/**
 * Runs a service call inside a server function, returning a domain refusal (recognised by `isRefusal`) as a result,
 * so the page can translate it. Any other error is let through.
 */
export async function toResult<T, E extends string>(
    isRefusal: (error: unknown) => error is { code: E },
    action: () => Promise<T>
): Promise<ActionResult<T, E>> {
    try {
        return { ok: true, value: await action() };
    } catch (error) {
        if (isRefusal(error)) {
            return { ok: false, error: error.code };
        }
        throw error;
    }
}
