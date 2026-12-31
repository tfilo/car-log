/** Sent with every response, static files and errors included (src/nitro/security-headers.server.ts). */
export const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    // Not `no-referrer`: OpenStreetMap's tile servers expect a referrer.
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()'
} as const;

/**
 * The `Cache-Control` of every HTML page and server function answer (src/nitro/security-headers.server.ts): neither the
 * browser nor a proxy may keep a copy, which could outlive the logout or reach someone else.
 */
export const PRIVATE_CACHE_CONTROL = 'private, no-store';

/** A new random value for the `nonce` of one response's inline scripts. */
export function createNonce(): string {
    return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/** The Content Security Policy of an HTML page whose inline scripts carry `nonce`. */
export function contentSecurityPolicy(nonce: string): string {
    return [
        "default-src 'self'",
        `script-src 'self' 'nonce-${nonce}'`,
        // The charts and the map style their elements inline.
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https://tile.openstreetmap.org",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'"
    ].join('; ');
}
