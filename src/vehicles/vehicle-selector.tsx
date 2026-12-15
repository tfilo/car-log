import { useTranslation } from 'react-i18next';
import { ChoiceSelect } from '../components/choice-select';
import { vehicleName } from './vehicle-name';
import type { VehicleListItem } from './vehicles.server';

/**
 * The one Vehicle selector of the Tankovanie, Výdavky and Štatistiky pages. The page keeps the selected Vehicle in its
 * URL as `vehicleId`, and `onSelect` changes it there. Hidden when the User has only one Vehicle.
 */
export function VehicleSelector({
    vehicles,
    selectedId,
    onSelect
}: Readonly<{ vehicles: VehicleListItem[]; selectedId: string; onSelect: (vehicleId: string) => void }>) {
    const { t } = useTranslation();
    if (vehicles.length < 2) {
        return null;
    }
    return (
        <ChoiceSelect
            // Starts afresh with each selected Vehicle, so it always shows the URL's Vehicle.
            key={selectedId}
            data-testid='vehicle-selector'
            label={t('vehicles.selector')}
            value={selectedId}
            onChange={onSelect}
            options={vehicles.map((vehicle) => ({
                value: vehicle.id,
                label: [vehicleName(vehicle), vehicle.licensePlate].filter(Boolean).join(' · ')
            }))}
        />
    );
}
