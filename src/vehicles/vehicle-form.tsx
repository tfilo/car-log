import { Button, Column, Flex, Grid, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { FormError } from '../components/form-error';
import type { ActionOutcome } from '../run-action';
import { FUELS, FUEL_UNIT } from './fuel';
import { vehiclesErrorKey } from './vehicles-error-key';
import { VehiclesErrorCode } from './vehicles.errors';
import { vehicleSchema, type VehicleFormValues } from './vehicles.schema';

/**
 * Adds or edits a Vehicle. `save` calls the server function with the form's values; once it succeeds, `onSaved` runs. A Fuel still used by
 * Refuelings is reported on the Fuels field, any other refusal below the form.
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
    onSaved: () => Promise<void>;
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
                const message = t(vehiclesErrorKey(result.error));
                if (result.error === VehiclesErrorCode.FUEL_IN_USE) {
                    formApi.setFieldMeta('fuels', (prev) => ({ ...prev, errorMap: { ...prev.errorMap, onSubmit: message } }));
                } else {
                    formApi.setErrorMap({ onSubmit: { form: message, fields: {} } });
                }
                return;
            }
            await onSaved();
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
                <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
                    {(error) => (
                        <FormError
                            message={error}
                            data-testid='vehicle-error'
                        />
                    )}
                </form.Subscribe>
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
