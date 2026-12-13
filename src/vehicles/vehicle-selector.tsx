import { useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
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
    // Remounted with each selected Vehicle (see `key` below), so the field always starts at the URL's value.
    const form = useAppForm({ defaultValues: { vehicleId: selectedId } });

    if (vehicles.length < 2) {
        return null;
    }
    return (
        <form.AppField
            name='vehicleId'
            listeners={{ onChange: ({ value }) => onSelect(value) }}
        >
            {(field) => (
                <field.Select
                    data-testid='vehicle-selector'
                    label={t('refuelings.vehicle')}
                    compact
                    options={vehicles.map((vehicle) => ({
                        value: vehicle.id,
                        label: [`${vehicle.manufacturer} ${vehicle.model}`, vehicle.licensePlate].filter(Boolean).join(' · ')
                    }))}
                />
            )}
        </form.AppField>
    );
}
