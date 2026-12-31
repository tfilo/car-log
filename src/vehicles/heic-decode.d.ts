// heic-decode ships no types. Only the call this app makes is declared.
declare module 'heic-decode' {
    /** Decodes the first image of a HEIC file to RGBA pixels (4 bytes a pixel), with its rotation and mirroring applied. */
    export default function decode(input: {
        buffer: Uint8Array;
    }): Promise<{ width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }>;
}
