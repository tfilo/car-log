import { odometerErrorMessageFor } from '../odometer/odometer-error-message';
import type { RefuelingsErrorCode } from './refuelings.errors';

/** The translated message of a refused or failed action on Refuelings. */
export const refuelingsErrorMessage = odometerErrorMessageFor<RefuelingsErrorCode>('refuelings');
