import { readFile } from 'node:fs/promises';
import { request as httpRequest, type OutgoingHttpHeaders } from 'node:http';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { resetDatabase } from './database';
import { clearEmails } from './maildev';
import { test } from './test';
import { latestToast } from './toasts';
import { registerUser, submitLogin } from './users';

const ONE_MB = 1024 * 1024;
const TEN_MB = 10 * ONE_MB;

test.beforeEach(async () => {
    await resetDatabase();
    await clearEmails();
});

/**
 * Sends a visitor's POST and returns the answer's status and text. The request is never finished: after `body` the
 * server is left waiting for more, so an answer means that it did not wait for the whole body.
 */
function postUnfinished(url: string, headers: OutgoingHttpHeaders, body: Buffer): Promise<{ status?: number; text: string }> {
    return new Promise((resolve, reject) => {
        const sent = httpRequest(url, { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', ...headers } }, (response) => {
            let text = '';
            response.setEncoding('utf8');
            response.on('data', (chunk: string) => (text += chunk));
            response.on('end', () => {
                resolve({ status: response.statusCode, text });
                sent.destroy();
            });
        });
        sent.on('error', reject);
        sent.write(body);
    });
}

async function importFile(page: Page, buffer: Buffer) {
    await page.getByTestId('import-file_hidden-input').setInputFiles({ name: 'car-log-backup.json', mimeType: 'application/json', buffer });
    await page.getByTestId('import-submit').click();
}

test('a visitor cannot send a large body, and a User can still import a Backup and upload a picture of exactly 10 MB', async ({
    page,
    baseURL
}) => {
    // A visitor's request to a server function, over 1 MB, with and without Content-Length.
    await registerUser(page, baseURL!, { email: 'jana@example.com', username: 'jana' });
    const loginRequest = page.waitForRequest((request) => request.url().includes('/_serverFn/') && request.method() === 'POST');
    await submitLogin(page, 'jana');
    const serverFn = (await loginRequest).url();
    await expect(page.getByTestId('dashboard_title')).toBeVisible();
    for (const type of ['application/json', 'multipart/form-data; boundary=x', 'application/x-www-form-urlencoded']) {
        for (const framing of [{ 'Content-Length': 400 * ONE_MB }, { 'Transfer-Encoding': 'chunked' }]) {
            const answer = await postUnfinished(serverFn, { ...framing, 'Content-Type': type }, Buffer.alloc(ONE_MB + 1, 'a'));
            expect(answer.status, `${type} ${JSON.stringify(framing)}`).toBe(413);
        }
    }

    // An upload without a session, or from another site, is refused while its body is still on its way.
    const pictureUpload = '/vehicle-picture-upload?vehicleId=0193a5e2-7c1d-7000-8000-000000000000';
    for (const path of ['/backup-import', pictureUpload]) {
        const url = `${baseURL}${path}`;
        const visitor = await postUnfinished(url, { 'Transfer-Encoding': 'chunked' }, Buffer.from('a'));
        expect(JSON.parse(visitor.text), path).toEqual({ ok: false, error: 'UNAUTHENTICATED' });
        const otherSite = { 'Transfer-Encoding': 'chunked', 'Sec-Fetch-Site': 'cross-site' };
        expect((await postUnfinished(url, otherSite, Buffer.from('a'))).status, path).toBe(403);
    }

    // A Backup of exactly BACKUP_MAX_MB is imported.
    const vehicle = {
        manufacturer: 'Škoda',
        model: 'Fabia',
        firstRegistration: null,
        licensePlate: null,
        vin: null,
        colour: null,
        picture: null,
        fuels: ['PETROL'],
        categories: [],
        refuelings: [],
        expenses: []
    };
    const backup = Buffer.alloc(TEN_MB, ' ');
    backup.write(JSON.stringify({ format: 'car-log-backup', version: 1, vehicles: [vehicle] }));
    await page.getByTestId('header_profile').click();
    await importFile(page, backup);
    await expect(latestToast(page, 'import-done')).toHaveText('Import je hotový. Pridané vozidlá: 1, tankovania: 0, výdavky: 0.');

    // A picture of exactly 10 MB is stored: a HEIC photo, filled up with an empty box (`free`) that readers skip.
    const photo = await readFile(join(import.meta.dirname, '../test/fixtures/vehicle.heic'));
    const filling = Buffer.alloc(TEN_MB - photo.length);
    filling.writeUInt32BE(filling.length, 0);
    filling.write('free', 4);
    await page.getByTestId('header_menu_item_4').click();
    await page.locator('button[data-testid^="vehicle-card-"]', { hasText: 'Škoda Fabia' }).click();
    await page
        .getByTestId('vehicle-picture-file_hidden-input')
        .setInputFiles({ name: 'vehicle.heic', mimeType: 'image/heic', buffer: Buffer.concat([photo, filling]) });
    await page.getByTestId('vehicle-picture-submit').click();
    await expect(latestToast(page, 'vehicle-picture-notice')).toHaveText('Fotografia bola uložená.');

    // One byte more is refused with the code of the message about its size. The page would not send it.
    const tooLarge = await page.request.post(pictureUpload, {
        headers: { 'Sec-Fetch-Site': 'same-origin' },
        data: Buffer.alloc(TEN_MB + 1)
    });
    expect(await tooLarge.json()).toEqual({ ok: false, error: 'PICTURE_TOO_LARGE' });
});
