import { describe, expect, it } from 'vitest';
import { listRefuelingsSchema, refuelingSchema, typedUnitPrice } from './refuelings.schema';

const REQUIRED = 'Toto pole je povinné.';
const INVALID_FUEL = 'Vyberte palivo zo zoznamu.';
const INVALID_AMOUNT = 'Zadajte množstvo väčšie ako 0, najviac 2000 s najviac 3 desatinnými miestami.';
const INVALID_COST = 'Zadajte sumu od 0 do 10000 € s najviac 2 desatinnými miestami.';
const INVALID_ODOMETER = 'Zadajte stav tachometra v celých km, najviac 9 999 999.';
const INVALID_DATE_TIME = 'Zadajte platný dátum a čas v tvare DD.MM.RRRR HH:mm:ss.';
const INVALID_LOCATION = 'Neplatná poloha na mape.';
const VEHICLE_ID = '0193a5e2-7c1d-7000-8000-000000000000';

const valid = {
    fuel: 'DIESEL',
    amount: '40.5',
    totalCost: '65.20',
    odometer: '120000',
    dateTime: '2026-03-01T14:05:00',
    fullTank: true,
    missed: false,
    location: null
};

function issuesOf(value: unknown) {
    return refuelingSchema.safeParse(value).error?.issues.map(({ path, message }) => ({ path, message }));
}

describe('refuelingSchema', () => {
    it('accepts a Refueling and turns the odometer reading into a number', () => {
        expect(refuelingSchema.parse(valid)).toEqual({
            fuel: 'DIESEL',
            amount: '40.5',
            totalCost: '65.20',
            odometer: 120000,
            dateTime: '2026-03-01T14:05:00',
            fullTank: true,
            missed: false,
            location: null
        });
    });

    it('accepts numbers typed the Slovak way, with a decimal comma and spaces between thousands', () => {
        expect(refuelingSchema.parse({ ...valid, amount: ' 40,512 ', totalCost: '1 065,2', odometer: '120 000' })).toMatchObject({
            amount: '40.512',
            totalCost: '1065.2',
            odometer: 120000
        });
    });

    it.each([
        ['the smallest amount', { amount: '0.001' }],
        ['the largest amount', { amount: '2000' }],
        ['a total cost of 0', { totalCost: '0' }],
        ['the largest total cost', { totalCost: '10000' }],
        ['an odometer reading of 0', { odometer: '0' }],
        ['the largest odometer reading', { odometer: '9999999' }],
        ['February 29 in a leap year', { dateTime: '2028-02-29T23:59:59' }]
    ])('accepts %s', (_, change) => {
        expect(refuelingSchema.safeParse({ ...valid, ...change }).success).toBe(true);
    });

    it.each([
        ['an empty amount', { amount: '' }, 'amount', REQUIRED],
        ['an empty total cost', { totalCost: '  ' }, 'totalCost', REQUIRED],
        ['an empty odometer reading', { odometer: '' }, 'odometer', REQUIRED],
        ['an empty date and time', { dateTime: '' }, 'dateTime', REQUIRED],
        ['an amount of 0', { amount: '0' }, 'amount', INVALID_AMOUNT],
        ['an amount of 0.000', { amount: '0,000' }, 'amount', INVALID_AMOUNT],
        ['a negative amount', { amount: '-1' }, 'amount', INVALID_AMOUNT],
        ['an amount with 4 decimals', { amount: '1.2345' }, 'amount', INVALID_AMOUNT],
        ['an amount that is too large', { amount: '2000.001' }, 'amount', INVALID_AMOUNT],
        ['an amount with too many digits', { amount: '10000' }, 'amount', INVALID_AMOUNT],
        ['an amount that is not a number', { amount: 'abc' }, 'amount', INVALID_AMOUNT],
        ['an amount with two decimal marks', { amount: '1.2.3' }, 'amount', INVALID_AMOUNT],
        ['an amount in exponent notation', { amount: '1e3' }, 'amount', INVALID_AMOUNT],
        ['a negative total cost', { totalCost: '-0.01' }, 'totalCost', INVALID_COST],
        ['a total cost with 3 decimals', { totalCost: '1.234' }, 'totalCost', INVALID_COST],
        ['a total cost that is too large', { totalCost: '10000.01' }, 'totalCost', INVALID_COST],
        ['a total cost with a currency sign', { totalCost: '65,20 €' }, 'totalCost', INVALID_COST],
        ['an odometer reading with decimals', { odometer: '120000.5' }, 'odometer', INVALID_ODOMETER],
        ['a negative odometer reading', { odometer: '-1' }, 'odometer', INVALID_ODOMETER],
        ['an odometer reading that is too large', { odometer: '10000000' }, 'odometer', INVALID_ODOMETER],
        ['an odometer reading with a unit', { odometer: '120000 km' }, 'odometer', INVALID_ODOMETER],
        ['a date and time the input could not read', { dateTime: 'UNKNOWN' }, 'dateTime', INVALID_DATE_TIME],
        ['February 30', { dateTime: '2026-02-30T10:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['February 29 outside a leap year', { dateTime: '2026-02-29T10:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['month 13', { dateTime: '2026-13-01T10:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['day 0', { dateTime: '2026-03-00T10:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['hour 25', { dateTime: '2026-03-01T25:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['hour 24', { dateTime: '2026-03-01T24:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['minute 60', { dateTime: '2026-03-01T10:60:00' }, 'dateTime', INVALID_DATE_TIME],
        ['second 60', { dateTime: '2026-03-01T10:00:60' }, 'dateTime', INVALID_DATE_TIME],
        ['a date without a time', { dateTime: '2026-03-01' }, 'dateTime', INVALID_DATE_TIME],
        ['a time without seconds', { dateTime: '2026-03-01T10:00' }, 'dateTime', INVALID_DATE_TIME],
        ['a UTC timestamp', { dateTime: '2026-03-01T10:00:00Z' }, 'dateTime', INVALID_DATE_TIME],
        ['milliseconds', { dateTime: '2026-03-01T10:00:00.000' }, 'dateTime', INVALID_DATE_TIME],
        ['the Slovak display format', { dateTime: '01.03.2026 10:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['a year before 1900', { dateTime: '1899-12-31T23:59:59' }, 'dateTime', INVALID_DATE_TIME],
        ['a year after 2100', { dateTime: '2101-01-01T00:00:00' }, 'dateTime', INVALID_DATE_TIME],
        ['a Fuel that is not on the list', { fuel: 'COAL' }, 'fuel', INVALID_FUEL],
        ['no Fuel', { fuel: '' }, 'fuel', INVALID_FUEL]
    ])('rejects %s', (_, change, field, message) => {
        expect(issuesOf({ ...valid, ...change })).toEqual([{ path: [field], message }]);
    });

    it.each([
        ['a Location', { latitude: 48.148598, longitude: 17.107748 }],
        ['the south-west edge of the map', { latitude: -90, longitude: -180 }],
        ['the north-east edge of the map', { latitude: 90, longitude: 180 }],
        ['a Location with more than 6 decimals, which is rounded when stored', { latitude: 48.1485981234, longitude: 17.1077481234 }]
    ])('accepts %s', (_, location) => {
        expect(refuelingSchema.parse({ ...valid, location }).location).toEqual(location);
    });

    it.each([
        ['a latitude below -90', { latitude: -90.000001, longitude: 17 }, ['location', 'latitude']],
        ['a latitude above 90', { latitude: 90.000001, longitude: 17 }, ['location', 'latitude']],
        ['a longitude below -180', { latitude: 48, longitude: -180.000001 }, ['location', 'longitude']],
        ['a longitude above 180', { latitude: 48, longitude: 180.000001 }, ['location', 'longitude']],
        ['a latitude that is not a number', { latitude: 'NaN', longitude: 17 }, ['location', 'latitude']],
        ['a latitude of NaN', { latitude: Number.NaN, longitude: 17 }, ['location', 'latitude']],
        ['an infinite longitude', { latitude: 48, longitude: Number.POSITIVE_INFINITY }, ['location', 'longitude']],
        ['a latitude without a longitude', { latitude: 48 }, ['location', 'longitude']],
        ['a longitude without a latitude', { longitude: 17 }, ['location', 'latitude']],
        ['a Location that is not an object', '48.1,17.1', ['location']],
        ['a Location left out instead of null', undefined, ['location']]
    ])('rejects %s', (_, location, path) => {
        expect(issuesOf({ ...valid, location })).toEqual([{ path, message: INVALID_LOCATION }]);
    });

    it('rejects a Full tank or Missed refueling mark that is not true or false', () => {
        expect(refuelingSchema.safeParse({ ...valid, fullTank: 'yes' }).success).toBe(false);
        expect(refuelingSchema.safeParse({ ...valid, missed: undefined }).success).toBe(false);
    });
});

describe('listRefuelingsSchema', () => {
    const page = { vehicleId: VEHICLE_ID, page: 0, pageSize: 10, fuel: null };

    it('accepts a page of every Fuel, or of one Fuel', () => {
        expect(listRefuelingsSchema.parse(page)).toEqual(page);
        expect(listRefuelingsSchema.parse({ ...page, page: 3, fuel: 'LPG' })).toEqual({ ...page, page: 3, fuel: 'LPG' });
    });

    it.each([
        ['a negative page', { page: -1 }],
        ['a page that is not whole', { page: 1.5 }],
        ['a page size of 0', { pageSize: 0 }],
        ['a page size over 100', { pageSize: 101 }],
        ['a Fuel that is not on the list', { fuel: 'COAL' }],
        ['a Vehicle id that is not a UUID', { vehicleId: 'abc' }]
    ])('rejects %s', (_, change) => {
        expect(listRefuelingsSchema.safeParse({ ...page, ...change }).success).toBe(false);
    });
});

describe('typedUnitPrice', () => {
    it('works out the Unit price from the cost and amount as the User types them', () => {
        expect(typedUnitPrice('65,20', '40,5')).toBe('1.610');
        expect(typedUnitPrice('1 065', '500')).toBe('2.130');
    });

    it('has no Unit price until both values are valid', () => {
        expect(typedUnitPrice('', '40,5')).toBeNull();
        expect(typedUnitPrice('65,20', '')).toBeNull();
        expect(typedUnitPrice('65,20', '0')).toBeNull();
        expect(typedUnitPrice('65,201', '40')).toBeNull();
        expect(typedUnitPrice('abc', '40')).toBeNull();
    });
});
