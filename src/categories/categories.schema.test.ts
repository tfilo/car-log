import { describe, expect, it } from 'vitest';
import { categorySchema, createCategorySchema, renameCategorySchema } from './categories.schema';

const REQUIRED = 'Toto pole je povinné.';
const TOO_LONG = 'Názov kategórie môže mať najviac 64 znakov.';
const ID = '0193a5e2-7c1d-7000-8000-000000000000';

function issuesOf(value: unknown) {
    return categorySchema.safeParse(value).error?.issues.map(({ path, message }) => ({ path, message }));
}

describe('categorySchema', () => {
    it('accepts a name and trims it', () => {
        expect(categorySchema.parse({ name: '  Výmena oleja ' })).toEqual({ name: 'Výmena oleja' });
        expect(categorySchema.safeParse({ name: 'a'.repeat(64) }).success).toBe(true);
    });

    it.each([
        ['an empty name', { name: '' }, REQUIRED],
        ['a name of spaces only', { name: '   ' }, REQUIRED],
        ['no name', {}, REQUIRED],
        ['a name that is too long', { name: 'a'.repeat(65) }, TOO_LONG]
    ])('rejects %s', (_, value, message) => {
        expect(issuesOf(value)).toEqual([{ path: ['name'], message }]);
    });

    it('names the Vehicle of a new Category and the Category to rename by valid ids', () => {
        expect(createCategorySchema.safeParse({ vehicleId: ID, name: 'STK' }).success).toBe(true);
        expect(createCategorySchema.safeParse({ vehicleId: 'abc', name: 'STK' }).success).toBe(false);
        expect(renameCategorySchema.safeParse({ categoryId: ID, name: 'STK' }).success).toBe(true);
        expect(renameCategorySchema.safeParse({ categoryId: 'abc', name: 'STK' }).success).toBe(false);
    });
});
