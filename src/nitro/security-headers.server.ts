import { definePlugin } from 'nitro';
import { SECURITY_HEADERS } from '../security-headers';

// The `response` hook runs for every response: pages, server functions, static files and errors. The Content Security
// Policy is not here: it needs the nonce of the page's scripts, so the root route sets it.
// The one exception is the framework's empty redirect of a `//…` URL, whose headers cannot be changed.
export default definePlugin((nitroApp) => {
    nitroApp.hooks.hook('response', (response) => {
        for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
            response.headers.set(name, value);
        }
    });
});
