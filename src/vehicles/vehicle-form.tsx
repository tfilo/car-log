import { Button, Column, Flex, Grid, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { placeRefusal } from '../form-refusal';
import type { ActionOutcome } from '../run-action';
import { FUELS, FUEL_UNIT } from './fuel';
import { vehiclesErrorKey } from './vehicles-error-key';
import { VehiclesErrorCode } from './vehicles.errors';
import { vehicleSchema, type VehicleFormValues } from './vehicles.schema';

/** The field a refusal is about, shown under that field; any other refusal is shown in a toast. */
const fieldOfError = {
    [VehiclesErrorCode.FUEL_IN_USE]: 'fuels'
} as const;

/**
 * Adds or edits a Vehicle. `save` calls the server function with the form's values; once it succeeds, `onSaved` runs with the saved values. A Fuel still used by
 * Refuelings is reported on the Fuels field, any other refusal in a toast.
 */
export function VehicleForm({
    defaultValues,
    submitLabel,
    save,
    onSaved,
    onCancel
}: Readonly<{
    defaultValues: VehicleFormValues;
    submitLabel: string;
    save: (values: VehicleFormValues) => Promise<ActionOutcome<unknown, VehiclesErrorCode>>;
    onSaved: (values: VehicleFormValues) => Promise<void>;
    onCancel: () => void;
}>) {
    const { t } = useTranslation();

    const form = useAppForm({
        defaultValues,
        validators: {
            onChange: vehicleSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await save(value);
            if (!result.ok) {
                placeRefusal(
                    formApi,
                    fieldOfError,
                    { error: result.error, message: t(vehiclesErrorKey(result.error)) },
                    { testId: 'vehicle-error' }
                );
                return;
            }
            await onSaved(value);
        }
    });

    const fuelOptions = FUELS.map((fuel) => ({
        value: fuel,
        label: t('vehicles.fuelWithUnit', { fuel: t(`vehicles.fuel.${fuel}`), unit: FUEL_UNIT[fuel] })
    }));

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                void form.handleSubmit();
            }}
            noValidate
        >
            <Section hasBorder={false}>
                <Grid maxRows={2}>
                    <Column>
                        <form.AppField name='manufacturer'>
                            {(field) => (
                                <field.Input
                                    data-testid='vehicle-manufacturer'
                                    label={t('vehicles.form.manufacturer')}
                                    autoComplete='off'
                                    required
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.AppField name='model'>
                            {(field) => (
                                <field.Input
                                    data-testid='vehicle-model'
                                    label={t('vehicles.form.model')}
                                    autoComplete='off'
                                    required
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column colspan={2}>
                        <form.AppField name='fuels'>
                            {(field) => (
                                <field.Select
                                    data-testid='vehicle-fuels'
                                    label={t('vehicles.form.fuels')}
                                    title={t('vehicles.form.fuels')}
                                    multiple
                                    allowEmptyOption
                                    required
                                    options={fuelOptions}
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.AppField name='firstRegistration'>
                            {(field) => (
                                <field.DateTimeInput
                                    data-testid='vehicle-first-registration'
                                    label={t('vehicles.form.firstRegistration')}
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.AppField name='licensePlate'>
                            {(field) => (
                                <field.Input
                                    data-testid='vehicle-license-plate'
                                    label={t('vehicles.form.licensePlate')}
                                    autoComplete='off'
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.AppField name='vin'>
                            {(field) => (
                                <field.Input
                                    data-testid='vehicle-vin'
                                    label={t('vehicles.form.vin')}
                                    autoComplete='off'
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.AppField name='colour'>
                            {(field) => (
                                <field.Input
                                    data-testid='vehicle-colour'
                                    label={t('vehicles.form.colour')}
                                    autoComplete='off'
                                />
                            )}
                        </form.AppField>
                    </Column>
                </Grid>
                <Flex>
                    <form.AppForm>
                        <form.SubscribeButton data-testid='vehicle-submit'>{submitLabel}</form.SubscribeButton>
                    </form.AppForm>
                    <Button
                        data-testid='vehicle-cancel'
                        variant='outline'
                        onClick={onCancel}
                    >
                        {t('vehicles.cancel')}
                    </Button>
                </Flex>
            </Section>
        </form>
    );
}
