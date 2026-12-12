import type { VehicleFormValues } from './vehicles.schema';
import type { VehicleDetail } from './vehicles.server';

/** The form of a new Vehicle: every field empty. */
export const emptyVehicleFormValues: VehicleFormValues = {
    manufacturer: '',
    model: '',
    fuels: [],
    firstRegistration: '',
    licensePlate: '',
    vin: '',
    colour: ''
};

/** The form values of a stored Vehicle: an empty field for each detail it does not have. */
export function vehicleFormValues(vehicle: VehicleDetail): VehicleFormValues {
    return {
        manufacturer: vehicle.manufacturer,
        model: vehicle.model,
        fuels: vehicle.fuels,
        firstRegistration: vehicle.firstRegistration ?? '',
        licensePlate: vehicle.licensePlate ?? '',
        vin: vehicle.vin ?? '',
        colour: vehicle.colour ?? ''
    };
}
