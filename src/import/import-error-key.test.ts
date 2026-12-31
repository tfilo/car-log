import { expect, it } from 'vitest';
import { i18n } from '../i18n';
import { importErrorKey } from './import-error-key';
import { ImportErrorCode } from './import.errors';

it('importErrorKey names the message of a refused file', () => {
    expect(i18n.t(importErrorKey(ImportErrorCode.INVALID_FILE))).toBe(
        'Súbor sa nepodarilo importovať, nič sa neuložilo. Opravte chyby v zozname a skúste to znova.'
    );
});
