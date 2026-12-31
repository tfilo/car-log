import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readSessionUser } from './auth/session-cookie.server';
import { ImportErrorCode } from './import/import.errors';
import type { ImportResult } from './import/import.server';
import { Route } from './routes/backup-import';
import { postUpload, UploadPath } from './upload';

vi.mock('./auth/session-cookie.server', () => ({ readSessionUser: vi.fn() }));

type Handlers = { POST: (context: { request: Request }) => Promise<Response> };

// The page's requests go straight to the Import's route.
beforeEach(() => {
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
        expect(path).toBe(UploadPath.BACKUP);
        const { POST } = Route.options.server!.handlers as unknown as Handlers;
        return POST({ request: new Request(`http://localhost:3000${path}`, init) });
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const upload = (content: string) => postUpload<ImportResult>(UploadPath.BACKUP, new File([content], 'car-log-backup.json'));

it('gives the page the code and every problem of a Backup the Import refuses', async () => {
    vi.mocked(readSessionUser).mockResolvedValue({
        id: '0193a5e2-7c1d-7000-8000-000000000000',
        username: 'jana',
        email: 'jana@example.com',
        role: 'USER'
    });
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
        expenses: [{ category: 'STK', price: '-1', odometer: null, dateTime: '2026-03-10T09:00:00', description: null }]
    };

    expect(await upload(JSON.stringify({ format: 'car-log-backup', version: 1, vehicles: [vehicle] }))).toEqual({
        ok: false,
        error: ImportErrorCode.INVALID_FILE,
        details: [
            { vehicle: 0, record: null, field: 'colour', message: 'Chýba povinné pole.' },
            { vehicle: 0, record: { kind: 'EXPENSE', index: 0 }, field: 'price', message: expect.any(String) }
        ]
    });
});
