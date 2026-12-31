/**
 * The body of an upload, or null when it is longer than `maxBytes`. A larger Content-Length is refused before anything is
 * read. It may be missing or wrong, so the bytes are counted as they arrive too, and reading stops at the first one over.
 */
export async function readBody(request: Request, maxBytes: number): Promise<Buffer<ArrayBuffer> | null> {
    if (Number(request.headers.get('content-length')) > maxBytes) {
        return null;
    }
    if (!request.body) {
        return Buffer.alloc(0);
    }
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) {
            return Buffer.concat(chunks, size);
        }
        size += value.byteLength;
        if (size > maxBytes) {
            // Not cancelled: that closes the connection, and the refusal could not be sent. Node discards the rest.
            return null;
        }
        chunks.push(value);
    }
}
