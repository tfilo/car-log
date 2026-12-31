import type { ActionResult } from './action-result';

/** A failure that is not a refusal: the server or the network broke. Each feature translates it next to its own error codes. */
export const UNEXPECTED = 'UNEXPECTED';

export type ActionOutcome<T, E extends string, D = never> = ActionResult<T, E | typeof UNEXPECTED, D>;

/**
 * Calls a server function, or sends an upload, from a form or a button. A refusal comes back as a result; anything else that goes wrong
 * (mail server down, database error, lost connection) becomes UNEXPECTED, so the page can say so instead of hanging.
 */
export async function runAction<T, E extends string, D = never>(
    action: () => Promise<ActionResult<T, E, D>>
): Promise<ActionOutcome<T, E, D>> {
    try {
        return await action();
    } catch (error) {
        console.error(error);
        return { ok: false, error: UNEXPECTED };
    }
}
