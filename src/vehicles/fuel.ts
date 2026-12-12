import { Fuel } from '../generated/prisma/enums';

/** The fixed unit of each Fuel, in which its Refuelings are recorded. */
export const FUEL_UNIT = {
    [Fuel.PETROL]: 'l',
    [Fuel.DIESEL]: 'l',
    [Fuel.LPG]: 'l',
    [Fuel.CNG]: 'kg',
    [Fuel.ELECTRICITY]: 'kWh',
    [Fuel.HYDROGEN]: 'kg'
} as const satisfies Record<Fuel, string>;

/** Every Fuel, in the order of the fixed list. */
export const FUELS = Object.values(Fuel);
