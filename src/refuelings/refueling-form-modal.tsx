import { useStore } from '@tanstack/react-form';
import { Column, Grid, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { FormModal } from '../components/form-modal';
import type { Fuel } from '../generated/prisma/enums';
import type { OdometerRecord } from '../odometer/odometer-history.server';
import { runAction } from '../run-action';
import { FUEL_UNIT } from '../vehicles/fuel';
import { wallClockNow } from '../wall-clock';
import { refuelingsErrorMessage } from './refuelings-error-message';
import { formatUnitPrice, toTypedDecimal } from './refuelings-format';
import { RefuelingsErrorCode } from './refuelings.errors';
import { createRefuelingFn, updateRefuelingFn } from './refuelings.functions';
import { refuelingSchema, typedUnitPrice, type RefuelingFormValues } from './refuelings.schema';
import type { RefuelingListItem } from './refuelings.server';

/** The field a refusal is about, shown under that field; any other refusal is shown below the form. */
const fieldOfError = {
    [RefuelingsErrorCode.FUEL_NOT_ON_VEHICLE]: 'fuel',
    [RefuelingsErrorCode.DUPLICATE]: 'dateTime',
    [RefuelingsErrorCode.ODOMETER_TOO_LOW]: 'odometer',
    [RefuelingsErrorCode.ODOMETER_TOO_HIGH]: 'odometer'
} as const;

function hasField(error: string): error is keyof typeof fieldOfError {
    return error in fieldOfError;
}

/** A new Refueling of the Vehicle's first Fuel, now, with a Full tank; or the values of a stored one, as the User types them. */
function formValues(fuels: Fuel[], refueling: RefuelingListItem | null): RefuelingFormValues {
    if (refueling === null) {
        return {
            fuel: fuels[0],
            amount: '',
            totalCost: '',
            odometer: '',
            dateTime: wallClockNow(),
            fullTank: true,
            missed: false
        };
    }
    return {
        fuel: refueling.fuel,
        amount: toTypedDecimal(refueling.amount),
        totalCost: toTypedDecimal(refueling.totalCost),
        odometer: String(refueling.odometer),
        dateTime: refueling.dateTime,
        fullTank: refueling.fullTank,
        missed: refueling.missed
    };
}

/**
 * Adds a Refueling to a Vehicle, or edits one (`refueling`). Mount it only while it is open, so that a new Refueling
 * starts at the current date and time. The Unit price is worked out live as the User types.
 */
export function RefuelingFormModal({
    vehicleId,
    fuels,
    refueling,
    onCancel,
    onSaved
}: Readonly<{
    vehicleId: string;
    /** The Vehicle's Fuels, in the order of the fixed list. */
    fuels: Fuel[];
    refueling: RefuelingListItem | null;
    onCancel: () => void;
    onSaved: () => Promise<void>;
}>) {
    const { t } = useTranslation();

    const form = useAppForm({
        defaultValues: formValues(fuels, refueling),
        validators: {
            onChange: refuelingSchema
        },
        onSubmit: async ({ value, formApi }) => {
            const result = await runAction<unknown, RefuelingsErrorCode, OdometerRecord>(() =>
                refueling === null
                    ? createRefuelingFn({ data: { vehicleId, ...value } })
                    : updateRefuelingFn({ data: { refuelingId: refueling.id, ...value } })
            );
            if (!result.ok) {
                const message = refuelingsErrorMessage(t, result.error, result.details);
                if (hasField(result.error)) {
                    formApi.setFieldMeta(fieldOfError[result.error], (prev) => ({
                        ...prev,
                        errorMap: { ...prev.errorMap, onSubmit: message }
                    }));
                } else {
                    formApi.setErrorMap({ onSubmit: { form: message, fields: {} } });
                }
                return;
            }
            await onSaved();
        }
    });

    const submitError = useStore(form.store, (state) => state.errorMap.onSubmit);
    const fuel = useStore(form.store, (state) => state.values.fuel);
    const price = useStore(form.store, (state) => typedUnitPrice(state.values.totalCost, state.values.amount));
    // The schema refuses a Fuel that is not on the list; until then there is no unit to show.
    const unit = FUEL_UNIT[fuel as Fuel] ?? '';

    const editing = refueling !== null;
    return (
        <FormModal
            data-testid='refueling-modal'
            open
            size='large'
            title={t(editing ? 'refuelings.editModal.title' : 'refuelings.addModal.title')}
            confirmLabel={t(editing ? 'refuelings.editModal.confirm' : 'refuelings.addModal.confirm')}
            onSubmit={() => form.handleSubmit()}
            onCancel={onCancel}
            error={submitError}
            errorTestId='refueling-error'
        >
            <Grid maxRows={2}>
                {fuels.length > 1 && (
                    <Column colspan={2}>
                        <form.AppField name='fuel'>
                            {(field) => (
                                <field.Select
                                    data-testid='refueling-fuel'
                                    label={t('refuelings.form.fuel')}
                                    compact
                                    required
                                    options={fuels.map((option) => ({
                                        value: option,
                                        label: t('vehicles.fuelWithUnit', { fuel: t(`vehicles.fuel.${option}`), unit: FUEL_UNIT[option] })
                                    }))}
                                />
                            )}
                        </form.AppField>
                    </Column>
                )}
                <Column>
                    <form.AppField name='amount'>
                        {(field) => (
                            <field.Input
                                data-testid='refueling-amount'
                                label={t('refuelings.form.amount', { unit })}
                                inputMode='decimal'
                                autoComplete='off'
                                required
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column>
                    <form.AppField name='totalCost'>
                        {(field) => (
                            <field.Input
                                data-testid='refueling-total-cost'
                                label={t('refuelings.form.totalCost')}
                                inputMode='decimal'
                                autoComplete='off'
                                required
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column>
                    <form.AppField name='odometer'>
                        {(field) => (
                            <field.Input
                                data-testid='refueling-odometer'
                                label={t('refuelings.form.odometer')}
                                inputMode='numeric'
                                autoComplete='off'
                                required
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column>
                    <form.AppField name='dateTime'>
                        {(field) => (
                            <field.DateTimeInput
                                data-testid='refueling-date-time'
                                label={t('refuelings.form.dateTime')}
                                type='dateTime'
                                closeDateTimePickerIfSelected={false}
                                required
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column>
                    <form.AppField name='fullTank'>
                        {(field) => (
                            <field.Switch
                                data-testid='refueling-full-tank'
                                label={t('refuelings.form.fullTank')}
                            />
                        )}
                    </form.AppField>
                </Column>
                <Column>
                    <form.AppField name='missed'>
                        {(field) => (
                            <field.Switch
                                data-testid='refueling-missed'
                                label={t('refuelings.form.missed')}
                            />
                        )}
                    </form.AppField>
                </Column>
            </Grid>
            <p
                data-testid='refueling-unit-price'
                aria-live='polite'
            >
                {price === null
                    ? t('refuelings.form.unitPriceUnknown')
                    : t('refuelings.form.unitPrice', { price: formatUnitPrice(price, unit) })}
            </p>
        </FormModal>
    );
}
