/* eslint-disable react-refresh/only-export-components */
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { Page } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { showOutcome } from '../../../components/toast';
import { runAction } from '../../../run-action';
import { VehicleForm } from '../../../vehicles/vehicle-form';
import { emptyVehicleFormValues } from '../../../vehicles/vehicle-form-values';
import { createVehicleFn } from '../../../vehicles/vehicles.functions';

// Adding a Vehicle, opened from the Vozidlá page.
export const Route = createFileRoute('/_authenticated/vehicles/new')({
    component: NewVehiclePage
});

function NewVehiclePage() {
    const { t } = useTranslation();
    const router = useRouter();
    const backToList = () => router.navigate({ to: '/vehicles' });

    return (
        <Page
            data-testid='vehicle-new'
            title={t('vehicles.addPage.title')}
            onBack={backToList}
        >
            <VehicleForm
                defaultValues={emptyVehicleFormValues}
                submitLabel={t('vehicles.addPage.submit')}
                save={(values) => runAction(() => createVehicleFn({ data: values }))}
                onSaved={async ({ manufacturer, model }) => {
                    showOutcome('vehicles', { kind: 'success', message: t('vehicles.added', { name: `${manufacturer} ${model}` }) });
                    await backToList();
                }}
                onCancel={() => void backToList()}
            />
        </Page>
    );
}
