import { expect, it } from 'vitest';
import { i18n } from '../i18n';
import { RefuelingsErrorCode } from './refuelings.errors';
import { refuelingsErrorMessage } from './refuelings-error-message';

it('refuelingsErrorMessage uses the messages of Refuelings', () => {
    expect(refuelingsErrorMessage(i18n.t, RefuelingsErrorCode.REFUELING_NOT_FOUND)).toBe('Tankovanie už neexistuje.');
});
