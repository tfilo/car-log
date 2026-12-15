/* eslint-disable react-refresh/only-export-components */
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { Notice, Page } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { CategoriesSection } from '../../../categories/categories-section';
import { categoriesErrorKey } from '../../../categories/categories-error-key';
import { listCategoriesFn } from '../../../categories/categories.functions';
import { showOutcome } from '../../../components/toast';
import { runAction } from '../../../run-action';
import { VehicleForm } from '../../../vehicles/vehicle-form';
import { vehicleFormValues } from '../../../vehicles/vehicle-form-values';
import { VehiclePictureForm } from '../../../vehicles/vehicle-picture-form';
import { vehicleName } from '../../../vehicles/vehicle-name';
import { vehiclesErrorKey } from '../../../vehicles/vehicles-error-key';
import { VehiclesErrorCode } from '../../../vehicles/vehicles.errors';
import { getVehicleFn, updateVehicleFn } from '../../../vehicles/vehicles.functions';
import { vehicleIdSchema } from '../../../vehicles/vehicles.schema';

// Editing one of the User's Vehicles, opened by clicking its card on the Vozidlá page: its details, its picture and its
// Categories.
export const Route = createFileRoute('/_authenticated/vehicles/$vehicleId')({
    loader: async ({ params }) => {
        // An id that is not a UUID cannot name a Vehicle, so the page says so rather than failing.
        if (!vehicleIdSchema.safeParse(params).success) {
            return { result: { ok: false, error: VehiclesErrorCode.VEHICLE_NOT_FOUND } as const, categories: null };
        }
        const data = { vehicleId: params.vehicleId };
        const [result, categories] = await Promise.all([
            runAction(() => getVehicleFn({ data })),
            runAction(() => listCategoriesFn({ data }))
        ]);
        return { result, categories };
    },
    component: EditVehiclePage
});

function EditVehiclePage() {
    const { t } = useTranslation();
    const router = useRouter();
    const { result, categories } = Route.useLoaderData();
    const { vehicleId } = Route.useParams();
    const backToList = () => router.navigate({ to: '/vehicles' });

    return (
        <Page
            data-testid='vehicle-edit'
            title={t('vehicles.editPage.title')}
            onBack={backToList}
        >
            {result.ok ? (
                <>
                    <VehicleForm
                        key={vehicleId}
                        defaultValues={vehicleFormValues(result.value)}
                        submitLabel={t('vehicles.editPage.submit')}
                        save={(values) => runAction(() => updateVehicleFn({ data: { vehicleId, ...values } }))}
                        onSaved={async ({ manufacturer, model }) => {
                            showOutcome('vehicles', {
                                kind: 'success',
                                message: t('vehicles.updated', { name: `${manufacturer} ${model}` })
                            });
                            await backToList();
                        }}
                        onCancel={() => void backToList()}
                    />
                    <VehiclePictureForm
                        key={`picture-${vehicleId}`}
                        vehicleId={vehicleId}
                        vehicleName={vehicleName(result.value)}
                        pictureId={result.value.pictureId}
                    />
                    {categories?.ok ? (
                        <CategoriesSection
                            key={`categories-${vehicleId}`}
                            vehicleId={vehicleId}
                            categories={categories.value}
                        />
                    ) : (
                        categories && (
                            <Notice
                                variant='danger'
                                data-testid='categories-error'
                            >
                                {t(categoriesErrorKey(categories.error))}
                            </Notice>
                        )
                    )}
                </>
            ) : (
                <Notice
                    variant='danger'
                    data-testid='vehicle-edit-error'
                >
                    {t(vehiclesErrorKey(result.error))}
                </Notice>
            )}
        </Page>
    );
}
