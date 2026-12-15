import { describe, expect, it } from 'vitest';
import {
    selectedVehicleSearchSchema,
    parseVehiclePictureUpload,
    pictureFileSchema,
    vehicleIdSchema,
    vehiclePictureParamsSchema,
    vehicleSchema,
    vehicleUpdateSchema
} from './vehicles.schema';

const REQUIRED = 'Toto pole je povinné.';
const FUEL_REQUIRED = 'Vyberte aspoň jedno palivo.';
const INVALID_FUEL = 'Vyberte palivo zo zoznamu.';
const DUPLICATE_FUEL = 'Každé palivo môže byť vybrané iba raz.';
const INVALID_DATE = 'Zadajte platný dátum v tvare DD.MM.RRRR.';
const INVALID_VEHICLE_ID = 'Neplatný identifikátor vozidla.';
const VEHICLE_ID = '0193a5e2-7c1d-7000-8000-000000000000';

const valid = {
    manufacturer: 'Škoda',
    model: 'Octavia',
    fuels: ['DIESEL'],
    firstRegistration: '',
    licensePlate: '',
    vin: '',
    colour: ''
};

function issuesOf(value: unknown) {
    return vehicleSchema.safeParse(value).error?.issues.map(({ path, message }) => ({ path, message }));
}

describe('vehicleSchema', () => {
    it('accepts a manufacturer, a model name and one Fuel, and stores the empty optional fields as none', () => {
        expect(vehicleSchema.parse(valid)).toEqual({
            manufacturer: 'Škoda',
            model: 'Octavia',
            fuels: ['DIESEL'],
            firstRegistration: null,
            licensePlate: null,
            vin: null,
            colour: null
        });
    });

    it('accepts every optional field, trims the texts and keeps several Fuels', () => {
        expect(
            vehicleSchema.parse({
                manufacturer: ' Toyota ',
                model: ' Prius Plug-in ',
                fuels: ['PETROL', 'ELECTRICITY'],
                firstRegistration: '2028-02-29',
                licensePlate: ' BA123XY ',
                vin: ' JTDKN3DP2D3012345 ',
                colour: ' strieborná '
            })
        ).toEqual({
            manufacturer: 'Toyota',
            model: 'Prius Plug-in',
            fuels: ['PETROL', 'ELECTRICITY'],
            firstRegistration: '2028-02-29',
            licensePlate: 'BA123XY',
            vin: 'JTDKN3DP2D3012345',
            colour: 'strieborná'
        });
    });

    it.each([
        ['an empty manufacturer', { manufacturer: '' }, 'manufacturer'],
        ['a manufacturer of only spaces', { manufacturer: '   ' }, 'manufacturer'],
        ['a missing manufacturer', { manufacturer: undefined }, 'manufacturer'],
        ['an empty model name', { model: '' }, 'model'],
        ['a model name of only spaces', { model: '  ' }, 'model'],
        ['a missing model name', { model: undefined }, 'model']
    ])('rejects %s as required', (_, change, field) => {
        expect(issuesOf({ ...valid, ...change })).toEqual([{ path: [field], message: REQUIRED }]);
    });

    it.each([
        ['no Fuel', [], FUEL_REQUIRED],
        ['a missing Fuel list', undefined, FUEL_REQUIRED],
        ['a Fuel not on the list', ['GASOLINE'], INVALID_FUEL],
        ['a Fuel in lower case', ['diesel'], INVALID_FUEL],
        ['an empty Fuel', [''], INVALID_FUEL]
    ])('rejects %s', (_, fuels, message) => {
        expect(issuesOf({ ...valid, fuels })?.[0]?.message).toBe(message);
    });

    it('rejects the same Fuel twice', () => {
        expect(issuesOf({ ...valid, fuels: ['DIESEL', 'LPG', 'DIESEL'] })).toEqual([{ path: ['fuels'], message: DUPLICATE_FUEL }]);
    });

    it.each([
        ['February 30', '2026-02-30'],
        ['February 29 of a common year', '2027-02-29'],
        ['month 13', '2026-13-01'],
        ['month 0', '2026-00-10'],
        ['day 32', '2026-01-32'],
        ['day 0', '2026-01-00'],
        ['a year before 1900', '1899-12-31'],
        ['a year after 2100', '2101-01-01'],
        ['a date with a time', '2026-01-01T00:00:00'],
        ['a date without leading zeros', '2026-1-1'],
        ['a date in the displayed format', '01.01.2026'],
        ['text the date input could not read', 'UNKNOWN'],
        ['no date at all', null]
    ])('rejects %s as a date of first registration', (_, firstRegistration) => {
        expect(issuesOf({ ...valid, firstRegistration })).toEqual([{ path: ['firstRegistration'], message: INVALID_DATE }]);
    });

    it.each([
        ['manufacturer', 65, 'Výrobca môže mať najviac 64 znakov.'],
        ['model', 65, 'Model môže mať najviac 64 znakov.'],
        ['licensePlate', 21, 'EČV môže mať najviac 20 znakov.'],
        ['vin', 33, 'VIN môže mať najviac 32 znakov.'],
        ['colour', 33, 'Farba môže mať najviac 32 znakov.']
    ])('rejects a %s of %i characters', (field, length, message) => {
        expect(issuesOf({ ...valid, [field]: 'a'.repeat(length) })).toEqual([{ path: [field], message }]);
        expect(issuesOf({ ...valid, [field]: 'a'.repeat(length - 1) })).toBeUndefined();
    });
});

describe('vehicleUpdateSchema', () => {
    it('names the Vehicle and its new details', () => {
        expect(vehicleUpdateSchema.parse({ ...valid, vehicleId: VEHICLE_ID })).toMatchObject({ vehicleId: VEHICLE_ID, model: 'Octavia' });
    });
});

describe('vehicleIdSchema', () => {
    it.each([
        ['an empty string', ''],
        ['a UUID with a missing digit', '0193a5e2-7c1d-7000-8000-00000000000'],
        ['a UUID with a non-hex character', '0193a5e2-7c1d-7000-8000-00000000000g'],
        ['a number', 42],
        ['a missing vehicleId', undefined]
    ])('rejects %s with a clear message', (_, vehicleId) => {
        expect(vehicleIdSchema.safeParse({ vehicleId }).error?.issues).toMatchObject([
            { path: ['vehicleId'], message: INVALID_VEHICLE_ID }
        ]);
    });
});

describe('pictureFileSchema', () => {
    const PICTURE_REQUIRED = 'Vyberte fotografiu.';
    const PICTURE_TOO_LARGE = 'Fotografia môže mať najviac 10 MB.';
    const PICTURE_UNSUPPORTED = 'Vyberte fotografiu vo formáte JPEG, PNG, WebP alebo HEIC.';
    const TEN_MB = 10 * 1024 * 1024;

    function file(name: string, type: string, size = 1000) {
        return new File([new Uint8Array(size)], name, { type });
    }

    function messagesOf(value: unknown) {
        return pictureFileSchema.safeParse(value).error?.issues.map(({ message }) => message);
    }

    it.each([
        ['photo.jpg', 'image/jpeg'],
        ['photo.JPEG', 'image/jpeg'],
        ['photo.png', 'image/png'],
        ['photo.webp', 'image/webp'],
        ['IMG_0001.HEIC', 'image/heic'],
        ['IMG_0001.heif', 'image/heif'],
        ['IMG_0001.HEIF', ''],
        // Browsers that cannot show HEIC often give it no type at all; its name still says what it is.
        ['IMG_0001.heic', '']
    ])('accepts %s (%s)', (name, type) => {
        expect(messagesOf(file(name, type))).toBeUndefined();
    });

    it('accepts a picture of exactly 10 MB', () => {
        expect(messagesOf(file('photo.jpg', 'image/jpeg', TEN_MB))).toBeUndefined();
    });

    it('refuses a picture one byte over 10 MB', () => {
        expect(messagesOf(file('photo.jpg', 'image/jpeg', TEN_MB + 1))).toEqual([PICTURE_TOO_LARGE]);
    });

    it.each([
        ['animation.gif', 'image/gif'],
        ['scan.tiff', 'image/tiff'],
        ['photo.avif', 'image/avif'],
        ['document.pdf', 'application/pdf'],
        ['notes.txt', 'text/plain'],
        ['photo.jpg.exe', ''],
        ['photo', ''],
        ['photo.png', 'text/html']
    ])('refuses %s (%s) as an unsupported format', (name, type) => {
        expect(messagesOf(file(name, type))).toEqual([PICTURE_UNSUPPORTED]);
    });

    it('refuses an empty file as an unsupported format', () => {
        expect(messagesOf(file('photo.jpg', 'image/jpeg', 0))).toEqual([PICTURE_UNSUPPORTED]);
    });

    it.each([null, undefined, 'photo.jpg', {}])('asks for a picture when given %s', (value) => {
        expect(messagesOf(value)).toEqual([PICTURE_REQUIRED]);
    });
});

describe('parseVehiclePictureUpload', () => {
    const picture = new File([new Uint8Array(10)], 'photo.jpg', { type: 'image/jpeg' });

    function upload(entries: [string, string | File][]) {
        const data = new FormData();
        for (const [name, value] of entries) {
            data.append(name, value);
        }
        return data;
    }

    it("takes the Vehicle's id and the file", () => {
        expect(
            parseVehiclePictureUpload(
                upload([
                    ['vehicleId', VEHICLE_ID],
                    ['picture', picture]
                ])
            )
        ).toEqual({ vehicleId: VEHICLE_ID, picture });
    });

    it.each([
        ['a plain object', { vehicleId: VEHICLE_ID, picture }],
        ['nothing', undefined],
        ['no vehicle id', upload([['picture', picture]])],
        [
            'a vehicle id that is not a UUID',
            upload([
                ['vehicleId', 'abc'],
                ['picture', picture]
            ])
        ],
        [
            'a vehicle id with an extra character',
            upload([
                ['vehicleId', `${VEHICLE_ID}0`],
                ['picture', picture]
            ])
        ],
        ['no picture', upload([['vehicleId', VEHICLE_ID]])],
        [
            'a picture that is text, not a file',
            upload([
                ['vehicleId', VEHICLE_ID],
                ['picture', 'photo.jpg']
            ])
        ],
        [
            'two pictures',
            upload([
                ['vehicleId', VEHICLE_ID],
                ['picture', picture],
                ['picture', picture]
            ])
        ]
    ])('refuses %s', (_, data) => {
        expect(() => parseVehiclePictureUpload(data)).toThrow();
    });
});

describe('vehiclePictureParamsSchema', () => {
    const PICTURE_ID = '0193a5e2-7c1d-7000-8000-000000000001';

    it('accepts a picture id', () => {
        expect(vehiclePictureParamsSchema.parse({ pictureId: PICTURE_ID })).toEqual({ pictureId: PICTURE_ID });
    });

    it.each([
        ['a picture id that is not a UUID', { pictureId: 'abc' }],
        ['a picture id with a path in it', { pictureId: `../${PICTURE_ID}` }],
        ['a picture id with an extra character', { pictureId: `${PICTURE_ID}0` }],
        ['no picture id', {}]
    ])('refuses %s', (_, params) => {
        expect(vehiclePictureParamsSchema.safeParse(params).success).toBe(false);
    });
});

const SELECTED_ID = '0193a5e2-7c1d-7000-8000-000000000000';

describe('selectedVehicleSearchSchema', () => {
    it('keeps a Vehicle id in the URL', () => {
        expect(selectedVehicleSearchSchema.parse({ vehicleId: SELECTED_ID })).toEqual({ vehicleId: SELECTED_ID });
    });

    it('drops a missing or malformed Vehicle id, so the page falls back to the first Vehicle', () => {
        expect(selectedVehicleSearchSchema.parse({})).toEqual({});
        expect(selectedVehicleSearchSchema.parse({ vehicleId: 'not-a-uuid' })).toEqual({});
        expect(selectedVehicleSearchSchema.parse({ vehicleId: 42 })).toEqual({});
    });

    it('keeps the request to open the add form', () => {
        expect(selectedVehicleSearchSchema.parse({ vehicleId: SELECTED_ID, add: true })).toEqual({ vehicleId: SELECTED_ID, add: true });
    });

    it('drops a malformed request to open the add form, so the page opens without it', () => {
        for (const add of [false, 'true', 'yes', 1, null, {}]) {
            expect(selectedVehicleSearchSchema.parse({ vehicleId: SELECTED_ID, add })).toEqual({ vehicleId: SELECTED_ID });
        }
    });
});
