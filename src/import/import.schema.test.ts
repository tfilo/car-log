import { describe, expect, it } from 'vitest';
import { MAX_IMPORT_BYTES, importFileInputSchema, importRequestSchema } from './import.schema';

/** The message of the first problem `schema` finds in `value`, or undefined when it accepts it. */
function messageOf(
    schema: { safeParse: (value: unknown) => { success: boolean; error?: { issues: { message: string }[] } } },
    value: unknown
) {
    return schema.safeParse(value).error?.issues[0].message;
}

describe('importFileInputSchema', () => {
    it('accepts a file of up to 10 MB', () => {
        expect(messageOf(importFileInputSchema, new File(['x'.repeat(MAX_IMPORT_BYTES)], 'export.json'))).toBeUndefined();
    });

    it('refuses a file over 10 MB', () => {
        expect(messageOf(importFileInputSchema, new File(['x'.repeat(MAX_IMPORT_BYTES + 1)], 'export.json'))).toBe(
            'Súbor môže mať najviac 10 MB.'
        );
    });

    it.each([null, undefined, 'export.json'])('refuses %j instead of a file', (value) => {
        expect(messageOf(importFileInputSchema, value)).toBe('Vyberte súbor.');
    });
});

describe('importRequestSchema', () => {
    it('accepts text of up to 10 MB', () => {
        expect(importRequestSchema.safeParse({ content: 'x'.repeat(MAX_IMPORT_BYTES) }).success).toBe(true);
    });

    it.each([
        ['longer text', { content: 'x'.repeat(MAX_IMPORT_BYTES + 1) }],
        ['no text', {}],
        ['a value that is not text', { content: 42 }]
    ])('refuses %s', (_, value) => {
        expect(importRequestSchema.safeParse(value).success).toBe(false);
    });
});
