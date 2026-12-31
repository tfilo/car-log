import type { ActionResult } from './action-result';

/**
 * The paths of the uploads that may be larger than MAX_BODY_BYTES. Each has a route of its own, which checks the session
 * before it reads the body and stops reading at its own limit. The README's nginx example names the same paths.
 */
export const UploadPath = {
    BACKUP: '/backup-import',
    VEHICLE_PICTURE: '/vehicle-picture-upload'
} as const;

/** The most bytes the body of any other request may have. */
export const MAX_BODY_BYTES = 1024 * 1024;

/** The status an upload's route answers a refusal with; its body is the refused ActionResult. */
const REFUSED = 422;

/** The answer of an upload's route: the outcome as JSON, which `postUpload` returns to the page. */
export function uploadResponse(result: ActionResult<unknown, string, unknown>): Response {
    return Response.json(result, { status: result.ok ? 200 : REFUSED, headers: { 'Cache-Control': 'no-store' } });
}

/** Sends a file the User picked to an upload's route and returns the outcome. Throws when the answer is not one, such as a proxy's error page. */
export async function postUpload<R extends ActionResult<unknown, string, unknown>>(path: string, file: File): Promise<R> {
    const response = await fetch(path, { method: 'POST', body: file });
    if (!response.ok && response.status !== REFUSED) {
        throw new Error(`The upload failed with status ${response.status}`);
    }
    return (await response.json()) as R;
}
