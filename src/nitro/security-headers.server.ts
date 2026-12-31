import { definePlugin } from 'nitro';
import { getRequestURL, type HTTPEvent } from 'nitro/h3';
import { PRIVATE_CACHE_CONTROL, SECURITY_HEADERS } from '../security-headers';

/** Sets the headers every response carries, and forbids keeping a copy of an HTML page or a server function's answer. */
export function setSecurityHeaders(response: Response, event: HTTPEvent): void {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        response.headers.set(name, value);
    }
    // Only pages are HTML. Everything else keeps the caching its route or the static file handler chose.
    const isPage = response.headers.get('Content-Type')?.startsWith('text/html');
    // By path, because refusals and errors of server functions have various content types. The URL is already
    // decoded here, so another spelling of the path, such as `/%5FserverFn/`, is covered too.
    if (isPage || getRequestURL(event).pathname.startsWith('/_serverFn/')) {
        response.headers.set('Cache-Control', PRIVATE_CACHE_CONTROL);
    }
}

// The `response` hook runs for every response: pages, server functions, static files and errors. The Content Security
// Policy is not here: it needs the nonce of the page's scripts, so the root route sets it.
// The one exception is the framework's empty redirect of a `//…` URL, whose headers cannot be changed.
export default definePlugin((nitroApp) => {
    nitroApp.hooks.hook('response', setSecurityHeaders);
});
