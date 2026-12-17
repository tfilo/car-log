import { errorKeyFor } from '../error-key';
import type { VehiclesErrorCode } from './vehicles.errors';

/** The translation key of a refused or failed action on Vehicles. */
export const vehiclesErrorKey = errorKeyFor<VehiclesErrorCode>('vehicles');
