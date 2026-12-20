import { describe, expect, it } from 'vitest';
import { categoryIdSchema, categorySchema, createCategorySchema, updateCategorySchema } from './categories.schema';

const REQUIRED = 'Toto pole je povinné.';
const TOO_LONG = 'Názov kategórie môže mať najviac 64 znakov.';
const ID = '0193a5e2-7c1d-7000-8000-000000000000';
const KM_INVALID = 'Zadajte vzdialenosť v celých km od 1 do 300 000, alebo pole nechajte prázdne.';
const MONTHS_INVALID = 'Zadajte počet mesiacov od 1 do 240, alebo pole nechajte prázdne.';
const NO_INTERVAL = { serviceIntervalKm: '', serviceIntervalMonths: '' };

function issuesOf(value: unknown) {
    return categorySchema.safeParse(value).error?.issues.map(({ path, message }) => ({ path, message }));
}

describe('categorySchema', () => {
    it('accepts a name and trims it', () => {
        expect(categorySchema.parse({ name: '  Výmena oleja ', ...NO_INTERVAL })).toEqual({
            name: 'Výmena oleja',
            serviceIntervalKm: null,
            serviceIntervalMonths: null
        });
        expect(categorySchema.safeParse({ name: 'a'.repeat(64), ...NO_INTERVAL }).success).toBe(true);
    });

    it.each([
        ['an empty name', { name: '', ...NO_INTERVAL }, REQUIRED],
        ['a name of spaces only', { name: '   ', ...NO_INTERVAL }, REQUIRED],
        ['no name', NO_INTERVAL, REQUIRED],
        ['a name that is too long', { name: 'a'.repeat(65), ...NO_INTERVAL }, TOO_LONG]
    ])('rejects %s', (_, value, message) => {
        expect(issuesOf(value)).toEqual([{ path: ['name'], message }]);
    });

    it('names the Vehicle of a new Category and the Category to edit by valid ids', () => {
        expect(createCategorySchema.safeParse({ vehicleId: ID, name: 'STK', ...NO_INTERVAL }).success).toBe(true);
        expect(createCategorySchema.safeParse({ vehicleId: 'abc', name: 'STK', ...NO_INTERVAL }).success).toBe(false);
        expect(updateCategorySchema.safeParse({ categoryId: ID, name: 'STK', ...NO_INTERVAL }).success).toBe(true);
        expect(updateCategorySchema.safeParse({ categoryId: 'abc', name: 'STK', ...NO_INTERVAL }).success).toBe(false);
    });
});

describe('categorySchema Service interval', () => {
    const intervalOf = (serviceIntervalKm: unknown, serviceIntervalMonths: unknown) =>
        categorySchema.safeParse({ name: 'Servis', serviceIntervalKm, serviceIntervalMonths });

    it('accepts km, months, both or neither, as typed, with spaces between thousands', () => {
        expect(intervalOf('15 000', '').data).toMatchObject({ serviceIntervalKm: 15_000, serviceIntervalMonths: null });
        expect(intervalOf('', '12').data).toMatchObject({ serviceIntervalKm: null, serviceIntervalMonths: 12 });
        expect(intervalOf('1', '1').data).toMatchObject({ serviceIntervalKm: 1, serviceIntervalMonths: 1 });
        expect(intervalOf('300 000', '240').data).toMatchObject({ serviceIntervalKm: 300_000, serviceIntervalMonths: 240 });
        expect(intervalOf(' ', '').data).toMatchObject({ serviceIntervalKm: null, serviceIntervalMonths: null });
    });

    it.each([['0'], ['300001'], ['1000000'], ['-5'], ['1,5'], ['1.5'], ['15k'], ['abc'], ['1e4'], [42], [null], [undefined]])(
        'rejects %j km with a clear message',
        (km) => {
            expect(intervalOf(km, '').error?.issues.map(({ path, message }) => ({ path, message }))).toEqual([
                { path: ['serviceIntervalKm'], message: KM_INVALID }
            ]);
        }
    );

    it.each([['0'], ['241'], ['13 months'], ['-1'], ['1,5'], ['abc'], [12], [null], [undefined]])(
        'rejects %j months with a clear message',
        (months) => {
            expect(intervalOf('', months).error?.issues.map(({ path, message }) => ({ path, message }))).toEqual([
                { path: ['serviceIntervalMonths'], message: MONTHS_INVALID }
            ]);
        }
    );
});

describe('categoryIdSchema', () => {
    it('accepts a UUID', () => {
        expect(categoryIdSchema.parse({ categoryId: ID })).toEqual({ categoryId: ID });
    });

    it.each([['not-a-uuid'], [''], [`${ID}0`], [42], [undefined]])('rejects %j with a clear message', (categoryId) => {
        expect(categoryIdSchema.safeParse({ categoryId }).error?.issues.map(({ message }) => message)).toEqual([
            'Neplatný identifikátor kategórie.'
        ]);
    });

    it('rejects a name that is not text', () => {
        expect(categorySchema.safeParse({ name: 42, ...NO_INTERVAL }).error?.issues.map(({ message }) => message)).toEqual([REQUIRED]);
    });
});
