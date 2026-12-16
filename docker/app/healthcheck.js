// The runtime image's HEALTHCHECK. The hardened image has no shell, curl or wget, so Node asks the app's
// /health route, which answers 200 only when the database answers too. Exits 0 when healthy, 1 otherwise.
// No imports and no top-level await, so it runs as CommonJS, outside any package.json.
const port = process.env.PORT ?? '3000';

fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(4000) }).then(
    (response) => process.exit(response.ok ? 0 : 1),
    () => process.exit(1)
);
