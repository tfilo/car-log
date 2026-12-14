import { describe, expect, it } from 'vitest';
import {
    createExpenseSchema,
    expenseFormSchema,
    expenseIdSchema,
    expenseSchema,
    listExpensesSchema,
    updateExpenseSchema
} from './expenses.schema';

const REQUIRED = 'Toto pole je povinné.';
const INVALID_CATEGORY = 'Vyberte kategóriu zo zoznamu.';
const INVALID_COST = 'Zadajte sumu od 0 do 99 999 999,99 € s najviac 2 desatinnými miestami.';
const INVALID_ODOMETER = 'Zadajte stav tachometra v celých km, najviac 9 999 999.';
const INVALID_DATE_TIME = 'Zadajte platný dátum a čas v tvare DD.MM.RRRR HH:mm:ss.';
const DESCRIPTION_TOO_LONG = 'Popis môže mať najviac 500 znakov.';
const CATEGORY_ID = '0193a5e2-7c1d-7000-8000-000000000001';
const VEHICLE_ID = '0193a5e2-7c1d-7000-8000-000000000000';

const valid = {
    categoryId: CATEGORY_ID,
    price: '45.50',
    description: 'Emisná kontrola',
    odometer: '120000',
    dateTime: '2026-03-01T14:05:00'
};

function issuesOf(value: unknown) {
    return expenseSchema.safeParse(value).error?.issues.map(({ path, message }) => ({ path, message }));
}

describe('expenseSchema', () => {
    it('accepts an Expense and turns the odometer reading into a number', () => {
        expect(expenseSchema.parse(valid)).toEqual({
            categoryId: CATEGORY_ID,
            price: '45.50',
            description: 'Emisná kontrola',
            odometer: 120000,
            dateTime: '2026-03-01T14:05:00'
        });
    });

    it('stores an empty description or Odometer reading as none, and trims the description', () => {
        expect(expenseSchema.parse({ ...valid, description: '   ', odometer: '' })).toMatchObject({ description: null, odometer: null });
        expect(expenseSchema.parse({ ...valid, description: '  Výmena oleja ', odometer: '  ' })).toMatchObject({
            description: 'Výmena oleja',
            odometer: null
        });
    });

    it('accepts numbers typed the Slovak way, with a decimal comma and spaces between thousands', () => {
        expect(expenseSchema.parse({ ...valid, price: '1 065,2', odometer: '120 000' })).toMatchObject({
            price: '1065.2',
            odometer: 120000
        });
    });

    it.each([
        ['a price of 0', { price: '0' }],
        ['the largest price', { price: '99999999.99' }],
        ['an odometer reading of 0', { odometer: '0' }],
        ['the largest odometer reading', { odometer: '9999999' }],
        ['the longest description', { description: 'a'.repeat(500) }],
        ['February 29 in a leap year', { dateTime: '2028-02-29T23:59:59' }]
    ])('accepts %s', (_, change) => {
        expect(expenseSchema.safeParse({ ...valid, ...change }).success).toBe(true);
    });

    it.each([
        ['no Category', { categoryId: '' }, 'categoryId', INVALID_CATEGORY],
        ['a Category id that is not a UUID', { categoryId: 'abc' }, 'categoryId', INVALID_CATEGORY],
        ['an empty price', { price: ' ' }, 'price', REQUIRED],
        ['a negative price', { price: '-0.01' }, 'price', INVALID_COST],
        ['a price with 3 decimals', { price: '1.234' }, 'price', INVALID_COST],
        ['a price that is too large', { price: '100000000' }, 'price', INVALID_COST],
        ['a price with a currency sign', { price: '45,50 €' }, 'price', INVALID_COST],
        ['a price in exponent notation', { price: '1e3' }, 'price', INVALID_COST],
        ['a price with two decimal marks', { price: '1.2.3' }, 'price', INVALID_COST],
        ['a description that is too long', { description: 'a'.repeat(501) }, 'description', DESCRIPTION_TOO_LONG],
        ['an odometer reading with decimals', { odometer: '120000.5' }, 'odometer', INVALID_ODOMETER],
        ['a negative odometer reading', { odometer: '-1' }, 'odometer', INVALID_ODOMETER],
        ['an odometer reading that is too large', { odometer: '10000000' }, 'odometer', INVALID_ODOMETER],
        ['an odometer reading with a unit', { odometer: '120000 km' }, 'odometer', INVALID_ODOMETER],
        ['an empty date and time', { dateTime: '' }, 'dateTime', REQUIRED],
        ['a date and time the input could not read', { dateTime: 'UNKNOWN' }, 'dateTime', INVALID_DATE_TIME],
        ['February 30', { dateTime: '2026-02-30T10:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['February 29 outside a leap year', { dateTime: '2026-02-29T10:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['month 13', { dateTime: '2026-13-01T10:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['hour 25', { dateTime: '2026-03-01T25:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['minute 60', { dateTime: '2026-03-01T10:60:00' }, 'dateTime', INVALID_DATE_TIME],
        ['a date without a time', { dateTime: '2026-03-01' }, 'dateTime', INVALID_DATE_TIME],
        ['a time without seconds', { dateTime: '2026-03-01T10:00' }, 'dateTime', INVALID_DATE_TIME],
        ['a UTC timestamp', { dateTime: '2026-03-01T10:00:00Z' }, 'dateTime', INVALID_DATE_TIME],
        ['the Slovak display format', { dateTime: '01.03.2026 10:00:00' }, 'dateTime', INVALID_DATE_TIME]
    ])('rejects %s', (_, change, field, message) => {
        expect(issuesOf({ ...valid, ...change })).toEqual([{ path: [field], message }]);
    });

    it('rejects a missing description or Odometer reading rather than taking it as empty', () => {
        expect(expenseSchema.safeParse({ ...valid, description: undefined }).success).toBe(false);
        expect(expenseSchema.safeParse({ ...valid, odometer: undefined }).success).toBe(false);
        expect(expenseSchema.safeParse({ ...valid, odometer: 120000 }).success).toBe(false);
        expect(expenseSchema.safeParse({ ...valid, description: 42 }).success).toBe(false);
    });
});

describe('the ids that name a Vehicle or an Expense', () => {
    const EXPENSE_ID = '0193a5e2-7c1d-7000-8000-000000000002';

    it('accepts a new Expense for a Vehicle and new values for an Expense', () => {
        expect(createExpenseSchema.safeParse({ ...valid, vehicleId: VEHICLE_ID }).success).toBe(true);
        expect(updateExpenseSchema.safeParse({ ...valid, expenseId: EXPENSE_ID }).success).toBe(true);
        expect(expenseIdSchema.parse({ expenseId: EXPENSE_ID })).toEqual({ expenseId: EXPENSE_ID });
    });

    it.each([['not-a-uuid'], [''], [`${VEHICLE_ID}0`], [42], [undefined]])('rejects the id %j', (id) => {
        expect(createExpenseSchema.safeParse({ ...valid, vehicleId: id }).success).toBe(false);
        expect(updateExpenseSchema.safeParse({ ...valid, expenseId: id }).success).toBe(false);
        expect(expenseIdSchema.safeParse({ expenseId: id }).error?.issues.map(({ message }) => message)).toEqual([
            'Neplatný identifikátor výdavku.'
        ]);
    });
});

describe('listExpensesSchema', () => {
    const page = { vehicleId: VEHICLE_ID, page: 0, pageSize: 10, categoryId: null };

    it('accepts a page of every Category or of one', () => {
        expect(listExpensesSchema.parse(page)).toEqual(page);
        expect(listExpensesSchema.parse({ ...page, categoryId: CATEGORY_ID })).toEqual({ ...page, categoryId: CATEGORY_ID });
    });

    it.each([
        ['a negative page', { page: -1 }],
        ['a page that is not whole', { page: 1.5 }],
        ['a page size of 0', { pageSize: 0 }],
        ['a page size over 100', { pageSize: 101 }],
        ['a Category id that is not a UUID', { categoryId: 'abc' }],
        ['a Vehicle id that is not a UUID', { vehicleId: 'abc' }]
    ])('rejects %s', (_, change) => {
        expect(listExpensesSchema.safeParse({ ...page, ...change }).success).toBe(false);
    });
});

describe('expenseFormSchema', () => {
    const OTHER_CATEGORY_ID = '0193a5e2-7c1d-7000-8000-000000000002';
    // CATEGORY_ID has a distance Service interval; OTHER_CATEGORY_ID has none.
    const schema = expenseFormSchema(new Set([CATEGORY_ID]));

    it('requires an Odometer reading in a Category with a distance interval', () => {
        expect(schema.safeParse({ ...valid, odometer: '' }).error?.issues.map(({ path, message }) => ({ path, message }))).toEqual([
            { path: ['odometer'], message: 'Kategória má servisný interval v km, preto zadajte stav tachometra.' }
        ]);
        expect(schema.safeParse({ ...valid, odometer: '   ' }).success).toBe(false);
        expect(schema.safeParse(valid).success).toBe(true);
    });

    it('leaves the reading optional in any other Category', () => {
        expect(schema.safeParse({ ...valid, categoryId: OTHER_CATEGORY_ID, odometer: '' }).success).toBe(true);
    });

    it('still refuses what expenseSchema refuses', () => {
        expect(schema.safeParse({ ...valid, odometer: 'abc' }).error?.issues.map(({ message }) => message)).toEqual([INVALID_ODOMETER]);
    });
});
