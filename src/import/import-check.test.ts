import { describe, expect, it } from 'vitest';
import { checkImportFile, type ImportIssue } from './import-check';

/** A valid backup file with one Vehicle, with any of the Vehicle's values changed. */
function fileWith(vehicle: Record<string, unknown> = {}, top: Record<string, unknown> = {}): string {
    return JSON.stringify({
        format: 'car-log-backup',
        version: 1,
        vehicles: [
            {
                manufacturer: 'Škoda',
                model: 'Octavia',
                firstRegistration: '2019-03-05',
                licensePlate: 'BA123XY',
                vin: null,
                colour: 'Modrá',
                picture: null,
                fuels: ['PETROL', 'LPG'],
                categories: [category()],
                refuelings: [refueling()],
                expenses: [expense()],
                ...vehicle
            }
        ],
        ...top
    });
}

function category(change: Record<string, unknown> = {}) {
    return { name: 'STK', serviceIntervalKm: null, serviceIntervalMonths: 24, ...change };
}

function refueling(change: Record<string, unknown> = {}) {
    return {
        fuel: 'PETROL',
        amount: '40.50',
        totalCost: '65.20',
        odometer: 50120,
        dateTime: '2026-03-01T14:05:00',
        fullTank: true,
        missed: false,
        location: null,
        ...change
    };
}

function expense(change: Record<string, unknown> = {}) {
    return {
        category: 'STK',
        price: '45.50',
        odometer: 50200,
        dateTime: '2026-03-02T09:00:00',
        description: 'Emisná kontrola',
        ...change
    };
}

function issuesOf(content: string): ImportIssue[] {
    const result = checkImportFile(content);
    if (result.ok) {
        throw new Error('Expected the file to be refused');
    }
    return result.issues;
}

const firstRefueling = { vehicle: 0, record: { kind: 'REFUELING', index: 0 } };
const firstExpense = { vehicle: 0, record: { kind: 'EXPENSE', index: 0 } };

describe('checkImportFile', () => {
    it('reads a valid file, trimming texts and turning empty optional texts into null', () => {
        const result = checkImportFile(fileWith({ manufacturer: ' Škoda ', colour: '', expenses: [expense({ description: '  ' })] }));

        expect(result).toEqual({
            ok: true,
            file: {
                format: 'car-log-backup',
                version: 1,
                vehicles: [
                    {
                        manufacturer: 'Škoda',
                        model: 'Octavia',
                        firstRegistration: '2019-03-05',
                        licensePlate: 'BA123XY',
                        vin: null,
                        colour: null,
                        picture: null,
                        fuels: ['PETROL', 'LPG'],
                        categories: [category()],
                        refuelings: [refueling()],
                        expenses: [expense({ description: null })]
                    }
                ]
            }
        });
    });

    it('refuses text that is not JSON', () => {
        expect(issuesOf('{"format": ')).toEqual([{ vehicle: null, record: null, field: null, message: 'Súbor nie je platný JSON.' }]);
    });

    it.each([
        ['an array', '[]'],
        ['a number', '42'],
        ['null', 'null'],
        ['an object of another kind', JSON.stringify({ version: 1, vehicles: [] })],
        ['another format', JSON.stringify({ format: 'car-log', version: 1, vehicles: [] })]
    ])('refuses %s as not a backup', (_, content) => {
        expect(issuesOf(content)).toEqual([
            {
                vehicle: null,
                record: null,
                field: null,
                message: 'Súbor nie je záloha: chýba v ňom "format": "car-log-backup".'
            }
        ]);
    });

    it.each([2, 0, '1', null])('refuses version %j', (version) => {
        expect(issuesOf(fileWith({}, { version }))).toEqual([
            { vehicle: null, record: null, field: null, message: 'Táto verzia súboru nie je podporovaná. Podporovaná je verzia 1.' }
        ]);
    });

    it('refuses a file without Vehicles', () => {
        expect(issuesOf(fileWith({}, { vehicles: [] }))).toEqual([
            { vehicle: null, record: null, field: 'vehicles', message: 'Súbor neobsahuje žiadne vozidlo.' }
        ]);
    });

    it('refuses unknown and missing fields', () => {
        const vehicle = JSON.parse(fileWith()).vehicles[0];
        delete vehicle.vin;
        const content = JSON.stringify({ format: 'car-log-backup', version: 1, extra: true, vehicles: [{ ...vehicle, mileage: 1 }] });

        expect(issuesOf(content)).toEqual([
            { vehicle: null, record: null, field: null, message: 'Neznáme polia: extra.' },
            { vehicle: 0, record: null, field: 'vin', message: 'Chýba povinné pole.' },
            { vehicle: 0, record: null, field: null, message: 'Neznáme polia: mileage.' }
        ]);
    });

    it('refuses an unknown Fuel, such as GASOLINE, and duplicate or missing Fuels', () => {
        expect(issuesOf(fileWith({ fuels: ['GASOLINE'] }))).toContainEqual({
            vehicle: 0,
            record: null,
            field: 'fuels.0',
            message: 'Zadajte palivo PETROL, DIESEL, LPG, CNG, ELECTRICITY alebo HYDROGEN.'
        });
        expect(issuesOf(fileWith({ fuels: ['PETROL', 'PETROL'] }))).toEqual([
            { vehicle: 0, record: null, field: 'fuels', message: 'Každé palivo môže byť v zozname iba raz.' }
        ]);
        expect(issuesOf(fileWith({ fuels: [], refuelings: [] }))).toEqual([
            { vehicle: 0, record: null, field: 'fuels', message: 'Zadajte zoznam aspoň jedného paliva.' }
        ]);
    });

    it('refuses empty and too long texts', () => {
        expect(issuesOf(fileWith({ manufacturer: '  ', model: 'x'.repeat(65), licensePlate: 'x'.repeat(21) }))).toEqual([
            { vehicle: 0, record: null, field: 'manufacturer', message: 'Hodnota nesmie byť prázdna.' },
            { vehicle: 0, record: null, field: 'model', message: 'Text môže mať najviac 64 znakov.' },
            { vehicle: 0, record: null, field: 'licensePlate', message: 'Text môže mať najviac 20 znakov.' }
        ]);
    });

    it('refuses a text with the NUL character, which the database cannot store', () => {
        expect(issuesOf(fileWith({ expenses: [expense({ description: 'a\u0000b' })] }))).toEqual([
            { ...firstExpense, field: 'description', message: 'Text nesmie obsahovať znak NUL (\\u0000).' }
        ]);
    });

    it.each(['2019-02-30', '2019-13-01', '2019-3-5', '05.03.2019', '2019-03-05T00:00:00', 20190305])(
        'refuses the first registration %j',
        (firstRegistration) => {
            expect(issuesOf(fileWith({ firstRegistration }))).toEqual([
                { vehicle: 0, record: null, field: 'firstRegistration', message: 'Zadajte platný dátum v tvare RRRR-MM-DD alebo null.' }
            ]);
        }
    );

    it.each([
        '2026-02-30T10:00:00',
        '2026-13-01T10:00:00',
        '2026-03-01T25:00:00',
        '2026-03-01T10:60:00',
        '2026-03-01 14:05:00',
        '2026-03-01T14:05',
        '2026-03-01T14:05:00Z',
        '2026-03-01T14:05:00.000+01:00',
        null
    ])('refuses the date and time %j', (dateTime) => {
        expect(issuesOf(fileWith({ refuelings: [refueling({ dateTime })] }))).toEqual([
            { ...firstRefueling, field: 'dateTime', message: 'Zadajte platný dátum a čas v tvare RRRR-MM-DDTHH:mm:ss.' }
        ]);
    });

    it.each(['0', '0.000', '-1', '100000', '40.5001', '40,5', 40.5, ''])('refuses the amount %j', (amount) => {
        expect(issuesOf(fileWith({ refuelings: [refueling({ amount })] }))).toEqual([
            {
                ...firstRefueling,
                field: 'amount',
                message: 'Zadajte množstvo ako text väčšie ako 0, najviac 99999.999 s najviac 3 desatinnými miestami za bodkou.'
            }
        ]);
    });

    it.each(['-1', '100000000', '1.001', '1,5', 12, null])('refuses the price %j', (price) => {
        expect(issuesOf(fileWith({ expenses: [expense({ price })] }))).toEqual([
            {
                ...firstExpense,
                field: 'price',
                message: 'Zadajte sumu ako text od 0 do 99999999.99 s najviac 2 desatinnými miestami za bodkou.'
            }
        ]);
    });

    it.each([50120.4, -1, 10_000_000, '50120'])('refuses the Odometer reading %j, which must be rounded to whole km', (odometer) => {
        expect(issuesOf(fileWith({ refuelings: [refueling({ odometer })] }))).toEqual([
            { ...firstRefueling, field: 'odometer', message: 'Zadajte stav tachometra ako celé číslo km od 0 do 9 999 999.' }
        ]);
    });

    it.each([
        ['a Location', { latitude: 48.148598, longitude: 17.107748 }],
        ['the edges of the map', { latitude: -90, longitude: 180 }],
        ['no Location', null]
    ])('accepts %s on a Refueling', (_, location) => {
        const result = checkImportFile(fileWith({ refuelings: [refueling({ location })] }));
        expect(result.ok && result.file.vehicles[0].refuelings[0].location).toEqual(location);
    });

    it.each([
        [{ latitude: 90.5, longitude: 17 }, 'location.latitude', 'Zadajte zemepisnú šírku ako číslo od -90 do 90.'],
        [{ latitude: -91, longitude: 17 }, 'location.latitude', 'Zadajte zemepisnú šírku ako číslo od -90 do 90.'],
        [{ latitude: '48.1', longitude: 17 }, 'location.latitude', 'Zadajte zemepisnú šírku ako číslo od -90 do 90.'],
        [{ latitude: 48, longitude: 180.000001 }, 'location.longitude', 'Zadajte zemepisnú dĺžku ako číslo od -180 do 180.'],
        [{ latitude: 48, longitude: -181 }, 'location.longitude', 'Zadajte zemepisnú dĺžku ako číslo od -180 do 180.'],
        [{ latitude: 48 }, 'location.longitude', 'Chýba povinné pole.'],
        [{ latitude: 48, longitude: 17, altitude: 140 }, 'location', 'Neznáme polia: altitude.'],
        ['48.1,17.1', 'location', 'Nesprávny typ hodnoty.']
    ])('refuses the Location %j', (location, field, message) => {
        expect(issuesOf(fileWith({ refuelings: [refueling({ location })] }))).toEqual([{ ...firstRefueling, field, message }]);
    });

    it('refuses a Refueling without its location field; no Location is null', () => {
        const withoutLocation: Record<string, unknown> = refueling();
        delete withoutLocation.location;

        expect(issuesOf(fileWith({ refuelings: [withoutLocation] }))).toEqual([
            { ...firstRefueling, field: 'location', message: 'Chýba povinné pole.' }
        ]);
    });

    it('accepts a picture as base64', () => {
        const result = checkImportFile(fileWith({ picture: 'UklGRg==' }));
        expect(result.ok && result.file.vehicles[0].picture).toBe('UklGRg==');
    });

    it.each(['not base64!', 'data:image/webp;base64,UklGRg==', 'UklGRg=', 42])('refuses the picture %j', (picture) => {
        expect(issuesOf(fileWith({ picture }))).toEqual([
            { vehicle: 0, record: null, field: 'picture', message: 'Zadajte fotografiu ako text v base64 alebo null.' }
        ]);
    });

    it('refuses a Vehicle without its picture or categories field', () => {
        const vehicle = JSON.parse(fileWith()).vehicles[0];
        delete vehicle.picture;
        delete vehicle.categories;

        expect(issuesOf(JSON.stringify({ format: 'car-log-backup', version: 1, vehicles: [{ ...vehicle, expenses: [] }] }))).toEqual([
            { vehicle: 0, record: null, field: 'picture', message: 'Chýba povinné pole.' },
            { vehicle: 0, record: null, field: 'categories', message: 'Chýba povinné pole.' }
        ]);
    });

    it('accepts Categories with no Expenses and with each part of a Service interval at its edges', () => {
        const categories = [
            category({ serviceIntervalKm: 1, serviceIntervalMonths: 240 }),
            category({ name: 'Olej', serviceIntervalKm: 300_000, serviceIntervalMonths: 1 }),
            category({ name: 'Diaľničná známka', serviceIntervalKm: null, serviceIntervalMonths: null })
        ];
        const result = checkImportFile(fileWith({ categories }));

        expect(result.ok && result.file.vehicles[0].categories).toEqual(categories);
    });

    it.each([0, 300_001, 1.5, '15000'])('refuses the Service interval distance %j', (serviceIntervalKm) => {
        expect(issuesOf(fileWith({ categories: [category({ serviceIntervalKm })] }))).toEqual([
            {
                vehicle: 0,
                record: null,
                field: 'categories.0.serviceIntervalKm',
                message: 'Zadajte servisný interval v km ako celé číslo od 1 do 300 000 alebo null.'
            }
        ]);
    });

    it.each([0, 241, 2.5, '12'])('refuses the Service interval time %j', (serviceIntervalMonths) => {
        expect(issuesOf(fileWith({ categories: [category({ serviceIntervalMonths })] }))).toEqual([
            {
                vehicle: 0,
                record: null,
                field: 'categories.0.serviceIntervalMonths',
                message: 'Zadajte servisný interval v mesiacoch ako celé číslo od 1 do 240 alebo null.'
            }
        ]);
    });

    it('refuses a Category without a name, or with an unknown field', () => {
        expect(issuesOf(fileWith({ categories: [category({ name: ' ' }), { ...category({ name: 'Olej' }), colour: 'red' }] }))).toEqual([
            { vehicle: 0, record: null, field: 'categories.0.name', message: 'Hodnota nesmie byť prázdna.' },
            { vehicle: 0, record: null, field: 'categories.1', message: 'Neznáme polia: colour.' }
        ]);
    });

    it('refuses two Categories whose names differ only in letter case', () => {
        expect(issuesOf(fileWith({ categories: [category(), category({ name: 'stk' })] }))).toEqual([
            {
                vehicle: 0,
                record: null,
                field: 'categories.1.name',
                message: 'Kategória s rovnakým názvom už vo vozidle je, aj keď sa líšia veľké a malé písmená.'
            }
        ]);
    });

    it('accepts an Expense naming its Category in another letter case', () => {
        expect(checkImportFile(fileWith({ expenses: [expense({ category: 'stk' })] })).ok).toBe(true);
    });

    it('refuses an Expense in a Category the Vehicle does not have', () => {
        expect(issuesOf(fileWith({ expenses: [expense({ category: 'Pneumatiky' })] }))).toEqual([
            { ...firstExpense, field: 'category', message: 'Vozidlo takú kategóriu nemá: chýba v jeho zozname categories.' }
        ]);
    });

    it('refuses an Expense without an Odometer reading in a Category with a Service interval distance', () => {
        const categories = [category({ serviceIntervalKm: 15_000 })];

        expect(issuesOf(fileWith({ categories, expenses: [expense({ odometer: null })] }))).toEqual([
            { ...firstExpense, field: 'odometer', message: 'Kategória má servisný interval v km, preto zadajte stav tachometra.' }
        ]);
    });

    it('accepts an Expense without an Odometer reading, a description or a cost', () => {
        expect(checkImportFile(fileWith({ expenses: [expense({ odometer: null, description: null, price: '0' })] })).ok).toBe(true);
    });

    it('refuses a Refueling of a Fuel the Vehicle does not have', () => {
        expect(issuesOf(fileWith({ fuels: ['DIESEL'] }))).toEqual([
            { ...firstRefueling, field: 'fuel', message: 'Vozidlo toto palivo nepoužíva: chýba v jeho zozname fuels.' }
        ]);
    });

    it('refuses a second Refueling of the same Fuel at the same date and time, but not of another Fuel', () => {
        const refuelings = [refueling(), refueling({ fuel: 'LPG' }), refueling({ amount: '1' })];

        expect(issuesOf(fileWith({ refuelings }))).toEqual([
            {
                vehicle: 0,
                record: { kind: 'REFUELING', index: 2 },
                field: 'dateTime',
                message: 'Tankovanie tohto paliva s rovnakým dátumom a časom už v súbore je.'
            }
        ]);
    });

    it('refuses a later record with a lower Odometer reading, Refueling or Expense, in any order in the file', () => {
        const refuelings = [refueling({ dateTime: '2026-04-01T08:00:00', odometer: 50100 }), refueling()];

        expect(issuesOf(fileWith({ refuelings }))).toEqual([
            {
                vehicle: 0,
                record: { kind: 'REFUELING', index: 0 },
                field: 'odometer',
                message: 'Stav tachometra musí byť ≥ 50\u00a0200 km (výdavok 02.03.2026 09:00:00).'
            }
        ]);
    });

    it('refuses records at the same date and time with different Odometer readings', () => {
        const refuelings = [refueling(), refueling({ fuel: 'LPG', odometer: 50121 })];

        expect(issuesOf(fileWith({ refuelings, expenses: [] }))).toEqual([
            {
                vehicle: 0,
                record: { kind: 'REFUELING', index: 1 },
                field: 'odometer',
                message: 'Stav tachometra musí byť ≤ 50\u00a0120 km (tankovanie 01.03.2026 14:05:00).'
            }
        ]);
    });

    it('names the last of the equal lowest readings at the same date and time, Refuelings before Expenses', () => {
        const refuelings = [refueling(), refueling({ fuel: 'LPG', odometer: 50121 })];
        const expenses = [expense({ dateTime: '2026-03-01T14:05:00', odometer: 50120 })];

        expect(issuesOf(fileWith({ refuelings, expenses }))).toEqual([
            {
                vehicle: 0,
                record: { kind: 'REFUELING', index: 1 },
                field: 'odometer',
                message: 'Stav tachometra musí byť ≤ 50\u00a0120 km (výdavok 01.03.2026 14:05:00).'
            }
        ]);
    });

    it('names the lowest reading when three records at the same date and time all have different readings', () => {
        const refuelings = [refueling({ odometer: 50122 }), refueling({ fuel: 'LPG', odometer: 50121 })];
        const expenses = [expense({ dateTime: '2026-03-01T14:05:00', odometer: 50120 })];

        expect(issuesOf(fileWith({ refuelings, expenses }))).toEqual([
            {
                vehicle: 0,
                record: { kind: 'REFUELING', index: 0 },
                field: 'odometer',
                message: 'Stav tachometra musí byť ≤ 50\u00a0120 km (výdavok 01.03.2026 14:05:00).'
            },
            {
                vehicle: 0,
                record: { kind: 'REFUELING', index: 1 },
                field: 'odometer',
                message: 'Stav tachometra musí byť ≤ 50\u00a0120 km (výdavok 01.03.2026 14:05:00).'
            }
        ]);
    });

    it('reports each record below one earlier high reading against that reading', () => {
        const refuelings = [
            refueling({ dateTime: '2026-03-01T14:05:00', odometer: 60000 }),
            refueling({ dateTime: '2026-03-05T14:05:00', odometer: 50500 }),
            refueling({ dateTime: '2026-03-10T14:05:00', odometer: 50600 })
        ];
        const tooLow = 'Stav tachometra musí byť ≥ 60\u00a0000 km (tankovanie 01.03.2026 14:05:00).';

        expect(issuesOf(fileWith({ refuelings, expenses: [] }))).toEqual([
            { vehicle: 0, record: { kind: 'REFUELING', index: 1 }, field: 'odometer', message: tooLow },
            { vehicle: 0, record: { kind: 'REFUELING', index: 2 }, field: 'odometer', message: tooLow }
        ]);
    });

    it('accepts equal Odometer readings at different dates, and at the same date and time', () => {
        const refuelings = [refueling(), refueling({ fuel: 'LPG' }), refueling({ dateTime: '2026-03-02T08:00:00' })];

        expect(
            checkImportFile(fileWith({ refuelings, expenses: [expense({ dateTime: '2026-03-03T08:00:00', odometer: 50120 })] })).ok
        ).toBe(true);
    });

    it('leaves an Expense without an Odometer reading out of the order', () => {
        const refuelings = [refueling(), refueling({ dateTime: '2026-03-10T08:00:00', odometer: 50800 })];
        const expenses = [
            expense({ dateTime: '2026-03-05T08:00:00', odometer: null }),
            expense({ dateTime: '2026-03-20T08:00:00', odometer: null })
        ];

        expect(checkImportFile(fileWith({ refuelings, expenses })).ok).toBe(true);
    });

    it('lists every problem of every Vehicle, in the order of the file', () => {
        const valid = JSON.parse(fileWith()).vehicles[0];
        const content = JSON.stringify({
            format: 'car-log-backup',
            version: 1,
            vehicles: [valid, { ...valid, fuels: ['DIESEL'], expenses: [expense({ odometer: 1 })] }]
        });

        expect(issuesOf(content)).toEqual([
            { vehicle: 1, record: { kind: 'REFUELING', index: 0 }, field: 'fuel', message: expect.any(String) },
            { vehicle: 1, record: { kind: 'EXPENSE', index: 0 }, field: 'odometer', message: expect.any(String) }
        ]);
    });
});
