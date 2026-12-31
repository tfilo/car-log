import { describe, expect, it } from 'vitest';
import { i18n } from '../i18n';
import { checkImportFile, type ImportIssue } from './import-check';
import { importIssueLines } from './import-issue-lines';

const NAMED = JSON.stringify({
    vehicles: [
        { manufacturer: 'Škoda', model: 'Fabia' },
        { manufacturer: 'Kia', model: 'Ceed' }
    ]
});

/** The line of one problem in a file with the text `content`. */
function lineOf(place: Partial<ImportIssue>, content = NAMED): string {
    const lines = importIssueLines(i18n.t, [{ vehicle: null, record: null, field: null, message: 'Chyba.', ...place }], content);
    expect(lines).toHaveLength(1);
    return lines[0];
}

describe('importIssueLines', () => {
    it.each<[string, Partial<ImportIssue>, string]>([
        ['the file', {}, 'Súbor: Chyba.'],
        ['a field of the file', { field: 'vehicles' }, 'Súbor, pole vehicles: Chyba.'],
        ['a Vehicle', { vehicle: 0 }, 'Vozidlo 1 (Škoda Fabia): Chyba.'],
        ['a field of the second Vehicle', { vehicle: 1, field: 'colour' }, 'Vozidlo 2 (Kia Ceed), pole colour: Chyba.'],
        ['a Refueling', { vehicle: 0, record: { kind: 'REFUELING', index: 2 } }, 'Vozidlo 1 (Škoda Fabia), tankovanie 3: Chyba.'],
        [
            'a field of a Refueling',
            { vehicle: 0, record: { kind: 'REFUELING', index: 0 }, field: 'amount' },
            'Vozidlo 1 (Škoda Fabia), tankovanie 1, pole amount: Chyba.'
        ],
        [
            'a field of an Expense',
            { vehicle: 0, record: { kind: 'EXPENSE', index: 1 }, field: 'price' },
            'Vozidlo 1 (Škoda Fabia), výdavok 2, pole price: Chyba.'
        ],
        ['a field of a Category', { vehicle: 0, field: 'categories.0.name' }, 'Vozidlo 1 (Škoda Fabia), pole categories.0.name: Chyba.']
    ])('says a problem is in %s', (_, place, line) => {
        expect(lineOf(place)).toBe(line);
    });

    it.each([
        ['has no model', { vehicles: [{ manufacturer: 'Škoda' }] }],
        ['has a manufacturer that is not a text', { vehicles: [{ manufacturer: 1, model: 'Fabia' }] }],
        ['has blank names', { vehicles: [{ manufacturer: ' ', model: '' }] }],
        ['is not an object', { vehicles: [null] }],
        ['is not in a list', { vehicles: {} }]
    ])('gives only the number of a Vehicle that %s', (_, data) => {
        expect(lineOf({ vehicle: 0, field: 'model' }, JSON.stringify(data))).toBe('Vozidlo 1, pole model: Chyba.');
    });

    it.each(['{"format": ', 'null', '42'])('says a problem is in the file when its text is %s', (content) => {
        expect(lineOf({}, content)).toBe('Súbor: Chyba.');
    });

    it('lists every problem that checkImportFile finds, in its order', () => {
        const vehicle = {
            manufacturer: 'Škoda',
            model: 'Fabia',
            firstRegistration: null,
            licensePlate: 'BA456ZZ',
            vin: null,
            picture: null,
            fuels: ['PETROL'],
            categories: [],
            refuelings: [],
            expenses: []
        };
        const content = JSON.stringify({
            format: 'car-log-backup',
            version: 1,
            vehicles: [vehicle, { ...vehicle, model: null, colour: null }]
        });
        const check = checkImportFile(content);

        expect(check.ok ? [] : importIssueLines(i18n.t, check.issues, content)).toEqual([
            'Vozidlo 1 (Škoda Fabia), pole colour: Chýba povinné pole.',
            expect.stringMatching(/^Vozidlo 2, pole model: /)
        ]);
    });
});
