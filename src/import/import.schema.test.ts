import { describe, expect, it } from 'vitest';
import { importFileInputSchema, importRequestSchema, megabytesToBytes } from './import.schema';

/** The message of the first problem `schema` finds in `value`, or undefined when it accepts it. */
function messageOf(
    schema: { safeParse: (value: unknown) => { success: boolean; error?: { issues: { message: string }[] } } },
    value: unknown
) {
    return schema.safeParse(value).error?.issues[0].message;
}

describe('megabytesToBytes', () => {
    it('counts a MB as 1024 × 1024 bytes', () => {
        expect(megabytesToBytes(10)).toBe(10_485_760);
    });
});

describe('importFileInputSchema', () => {
    const schema = importFileInputSchema(2);

    it('accepts a file of up to the configured MB', () => {
        expect(messageOf(schema, new File(['x'.repeat(megabytesToBytes(2))], 'export.json'))).toBeUndefined();
    });

    it('refuses a larger file, naming the limit', () => {
        expect(messageOf(schema, new File(['x'.repeat(megabytesToBytes(2) + 1)], 'export.json'))).toBe('Súbor môže mať najviac 2 MB.');
    });

    it.each([null, undefined, 'export.json'])('refuses %j instead of a file', (value) => {
        expect(messageOf(schema, value)).toBe('Vyberte súbor.');
    });
});

describe('importRequestSchema', () => {
    it('accepts text; its length is checked against the configured limit by the Import', () => {
        expect(importRequestSchema.safeParse({ content: '{}' }).success).toBe(true);
    });

    it.each([
        ['no text', {}],
        ['a value that is not text', { content: 42 }]
    ])('refuses %s', (_, value) => {
        expect(importRequestSchema.safeParse(value).success).toBe(false);
    });
});
