import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { translated } from './validation';

function messagesOf(schema: z.ZodType, value: unknown): string[] {
    const result = schema.safeParse(value);
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('translated', () => {
    it('gives a Zod error its Slovak message', () => {
        const schema = z.string().min(1, { error: translated('validation.required') });

        expect(messagesOf(schema, '')).toEqual(['Toto pole je povinné.']);
    });

    it('puts the values into the message', () => {
        const schema = z.string().min(1, { error: translated('import.validation.unknownFields', { fields: 'farba, rok' }) });

        expect(messagesOf(schema, '')).toEqual(['Neznáme polia: farba, rok.']);
    });
});
