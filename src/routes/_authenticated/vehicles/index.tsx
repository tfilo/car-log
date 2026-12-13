/* eslint-disable react-refresh/only-export-components */
import { PlusIcon, TrashIcon } from '@heroicons/react/16/solid';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { Button, Card, Column, Flex, Grid, Modal, Page } from '@tfilo/tope-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormError } from '../../../components/form-error';
import { runAction } from '../../../run-action';
import { vehiclePictureUrl } from '../../../vehicles/vehicle-picture-url';
import { vehiclesErrorKey } from '../../../vehicles/vehicles-error-key';
import { deleteVehicleFn, listVehiclesFn } from '../../../vehicles/vehicles.functions';
import type { VehicleListItem } from '../../../vehicles/vehicles.server';

// Vozidlá: the User's Vehicles as cards. Clicking a card opens its edit page; its action button deletes it after a
// confirmation. The only place to add a Vehicle.
export const Route = createFileRoute('/_authenticated/vehicles/')({
    loader: () => runAction(() => listVehiclesFn()),
    component: VehiclesPage
});

/** What the page tells the User after a delete: a confirmation, or why it failed. */
type Notice = { kind: 'success' | 'error'; message: string };

function vehicleName(vehicle: VehicleListItem) {
    return `${vehicle.manufacturer} ${vehicle.model}`;
}

function VehiclesPage() {
    const { t } = useTranslation();
    const router = useRouter();
    const result = Route.useLoaderData();
    const [deleting, setDeleting] = useState<VehicleListItem | null>(null);
    const [notice, setNotice] = useState<Notice | null>(null);

    /** The licence plate, if any, and the Fuels. */
    const describe = (vehicle: VehicleListItem) =>
        [vehicle.licensePlate, vehicle.fuels.map((fuel) => t(`vehicles.fuel.${fuel}`)).join(', ')].filter(Boolean).join(' · ');

    const remove = async (vehicle: VehicleListItem) => {
        setNotice(null);
        const outcome = await runAction(() => deleteVehicleFn({ data: { vehicleId: vehicle.id } }));
        setNotice(
            outcome.ok
                ? { kind: 'success', message: t('vehicles.deleted', { name: vehicleName(vehicle) }) }
                : { kind: 'error', message: t(vehiclesErrorKey(outcome.error)) }
        );
        await router.invalidate();
    };

    return (
        <Page
            data-testid='vehicles'
            title={t('vehicles.title')}
        >
            {result.ok ? (
                <>
                    <Flex justify='end'>
                        <Button
                            data-testid='vehicles-add'
                            icon={PlusIcon}
                            onClick={() => router.navigate({ to: '/vehicles/new' })}
                        >
                            {t('vehicles.add')}
                        </Button>
                    </Flex>
                    {notice?.kind === 'success' && (
                        <p
                            role='status'
                            data-testid='vehicles-notice'
                        >
                            {notice.message}
                        </p>
                    )}
                    {notice?.kind === 'error' && (
                        <FormError
                            data-testid='vehicles-error'
                            message={notice.message}
                        />
                    )}
                    {result.value.length > 0 ? (
                        <Grid data-testid='vehicles-grid'>
                            {result.value.map((vehicle) => (
                                <Column key={vehicle.id}>
                                    <Card
                                        data-testid={`vehicle-card-${vehicle.id}`}
                                        title={vehicleName(vehicle)}
                                        description={describe(vehicle)}
                                        imageUrl={vehicle.pictureId ? vehiclePictureUrl(vehicle.pictureId, 'small') : undefined}
                                        onClick={() => router.navigate({ to: '/vehicles/$vehicleId', params: { vehicleId: vehicle.id } })}
                                        actionIcon={TrashIcon}
                                        actionLabel={t('vehicles.deleteAction')}
                                        onAction={() => setDeleting(vehicle)}
                                    />
                                </Column>
                            ))}
                        </Grid>
                    ) : (
                        <p data-testid='vehicles-empty'>{t('vehicles.empty')}</p>
                    )}
                </>
            ) : (
                <FormError
                    data-testid='vehicles-error'
                    message={t(vehiclesErrorKey(result.error))}
                />
            )}
            <Modal
                data-testid='vehicles-delete-modal'
                openModal={deleting !== null}
                variant='danger'
                title={t('vehicles.deleteModal.title')}
                body={t('vehicles.deleteModal.body', { name: deleting ? vehicleName(deleting) : '' })}
                confirmLabel={t('vehicles.deleteModal.confirm')}
                onClose={async (confirm) => {
                    const vehicle = deleting;
                    setDeleting(null);
                    if (confirm && vehicle) {
                        await remove(vehicle);
                    }
                }}
            />
        </Page>
    );
}
