import { bodyLimit, defineMiddleware } from 'nitro/h3';
import { MAX_BODY_BYTES, UploadPath } from '../upload';

const UPLOAD_PATHS: ReadonlySet<string> = new Set(Object.values(UploadPath));

const limit = bodyLimit(MAX_BODY_BYTES);

// The framework reads the whole body of a server function's request into memory before it checks anything, so a larger
// one is refused with 413 here: at once by its Content-Length, or while it is read, by counting the bytes that arrive.
// It covers every path but the uploads', so no other spelling of a server function's path gets around it.
export default defineMiddleware((event, next) => (UPLOAD_PATHS.has(event.url.pathname) ? next() : limit(event, next)));
