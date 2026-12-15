import { TrashIcon } from '@heroicons/react/16/solid';
import { useRouter } from '@tanstack/react-router';
import { Column, Flex, Grid, Modal, Section, useAppForm } from '@tfilo/tope-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormError } from '../components/form-error';
import { runAction } from '../run-action';
import { vehiclePictureUrl } from './vehicle-picture-url';
import { vehiclesErrorKey } from './vehicles-error-key';
import { VehiclesErrorCode } from './vehicles.errors';
import { removeVehiclePictureFn, uploadVehiclePictureFn } from './vehicles.functions';
import { PICTURE_ACCEPT, pictureFileSchema, type PictureId } from './vehicles.schema';

/** Refusals about the picked file itself, shown on the file field rather than below the form. */
const FILE_REFUSALS: string[] = [
    VehiclesErrorCode.PICTURE_TOO_LARGE,
    VehiclesErrorCode.PICTURE_TOO_MANY_PIXELS,
    VehiclesErrorCode.PICTURE_UNSUPPORTED
];

/**
 * The profile picture of a Vehicle on its edit page: the current picture, a form to upload a new one that replaces it,
 * and a button that removes it after a confirmation. Each change is saved at once, apart from the Vehicle's details.
 */
export function VehiclePictureForm({
    vehicleId,
    vehicleName,
    pictureId
}: Readonly<{ vehicleId: string; vehicleName: string; pictureId: PictureId | null }>) {
    const { t } = useTranslation();
    const router = useRouter();
    const [notice, setNotice] = useState<string | null>(null);
    const [removeError, setRemoveError] = useState<string | null>(null);
    const [confirmingRemove, setConfirmingRemove] = useState(false);

    const clearMessages = () => {
        setNotice(null);
        setRemoveError(null);
    };

    const form = useAppForm({
        defaultValues: { picture: null as File | null },
        onSubmit: async ({ value, formApi }) => {
            clearMessages();
            const body = new FormData();
            body.append('vehicleId', vehicleId);
            body.append('picture', value.picture!);
            const result = await runAction(() => uploadVehiclePictureFn({ data: body }));
            if (!result.ok) {
                const message = t(vehiclesErrorKey(result.error));
                if (FILE_REFUSALS.includes(result.error)) {
                    formApi.setFieldMeta('picture', (prev) => ({ ...prev, errorMap: { ...prev.errorMap, onSubmit: message } }));
                } else {
                    formApi.setErrorMap({ onSubmit: { form: message, fields: {} } });
                }
                return;
            }
            formApi.reset();
            setNotice(t('vehicles.picture.uploaded'));
            await router.invalidate();
        }
    });

    const remove = async () => {
        clearMessages();
        const result = await runAction(() => removeVehiclePictureFn({ data: { vehicleId } }));
        if (!result.ok) {
            setRemoveError(t(vehiclesErrorKey(result.error)));
            return;
        }
        setNotice(t('vehicles.picture.removed'));
        await router.invalidate();
    };

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                void form.handleSubmit();
            }}
            noValidate
        >
            <Section
                title={t('vehicles.picture.title')}
                actions={
                    pictureId
                        ? [{ icon: TrashIcon, title: t('vehicles.picture.remove'), onClick: () => setConfirmingRemove(true) }]
                        : undefined
                }
            >
                {pictureId ? (
                    <img
                        data-testid='vehicle-picture'
                        src={vehiclePictureUrl(pictureId)}
                        alt={t('vehicles.picture.alt', { name: vehicleName })}
                        className='size-auto max-h-[24rem] max-w-full self-center rounded-md object-contain'
                    />
                ) : (
                    <p data-testid='vehicle-picture-none'>{t('vehicles.picture.none')}</p>
                )}
                <Grid maxRows={1}>
                    <Column>
                        <form.AppField
                            name='picture'
                            validators={{ onChange: pictureFileSchema }}
                        >
                            {(field) => (
                                <field.FileInput
                                    data-testid='vehicle-picture-file'
                                    label={t('vehicles.picture.file')}
                                    accept={PICTURE_ACCEPT}
                                />
                            )}
                        </form.AppField>
                        <p className='text-sm text-secondary'>{t('vehicles.picture.hint')}</p>
                    </Column>
                </Grid>
                <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                    {(error) => (
                        <FormError
                            message={error}
                            data-testid='vehicle-picture-error'
                        />
                    )}
                </form.Subscribe>
                <FormError
                    message={removeError}
                    data-testid='vehicle-picture-remove-error'
                />
                {notice && (
                    <p
                        role='status'
                        data-testid='vehicle-picture-notice'
                    >
                        {notice}
                    </p>
                )}
                <Flex>
                    <form.AppForm>
                        <form.SubscribeButton data-testid='vehicle-picture-submit'>{t('vehicles.picture.upload')}</form.SubscribeButton>
                    </form.AppForm>
                </Flex>
            </Section>
            <Modal
                data-testid='vehicle-picture-remove-modal'
                openModal={confirmingRemove}
                variant='danger'
                title={t('vehicles.picture.removeModal.title')}
                body={t('vehicles.picture.removeModal.body', { name: vehicleName })}
                confirmLabel={t('vehicles.picture.removeModal.confirm')}
                onClose={async (confirm) => {
                    setConfirmingRemove(false);
                    if (confirm) {
                        await remove();
                    }
                }}
            />
        </form>
    );
}
