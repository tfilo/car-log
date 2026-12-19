import { useSelector } from '@tanstack/react-form';
import { Column, Grid, useAppForm } from '@tfilo/tope-ui';
import { useEffect, useId, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { FormModal } from '../components/form-modal';
import { placeRefusal } from '../form-refusal';
import type { Fuel } from '../generated/prisma/enums';
import { formatLocation } from '../map/location';
import { LocationPicker } from '../map/location-picker';
import { useCurrentLocation, type CurrentLocationStatus } from '../map/use-current-location';
import type { OdometerRecord } from '../odometer/odometer-record';
import { runAction } from '../run-action';
import { FUEL_UNIT } from '../vehicles/fuel';
import { wallClockNow } from '../wall-clock';
import { refuelingsErrorMessage } from './refuelings-error-message';
import { refuelingFormValues, newRefuelingFormValues } from './refueling-form-values';
import { formatUnitPrice } from './refuelings-format';
import { RefuelingsErrorCode } from './refuelings.errors';
import { createRefuelingFn, latestLocationFn, updateRefuelingFn } from './refuelings.functions';
import { refuelingSchema, typedUnitPrice, type Location } from './refuelings.schema';
import type { RefuelingListItem } from './refuelings.server';

/** The field a refusal is about, shown under that field; any other refusal is shown in a toast. */
const fieldOfError = {
    [RefuelingsErrorCode.FUEL_NOT_ON_VEHICLE]: 'fuel',
    [RefuelingsErrorCode.DUPLICATE]: 'dateTime',
    [RefuelingsErrorCode.ODOMETER_TOO_LOW]: 'odometer',
    [RefuelingsErrorCode.ODOMETER_TOO_HIGH]: 'odometer'
} as const;

/**
 * Adds a Refueling to a Vehicle, or edits one (`refueling`). Mount it only while it is open, so that a new Refueling
 * starts at the current date and time, and at the device's current position when the browser gives it. An edited
 * Refueling keeps its Location until the User moves or removes the pin. The Unit price is worked out live as the User
 * types.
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
    const toastContainerId = useId();

    const form = useAppForm({
        defaultValues: refueling === null ? newRefuelingFormValues(fuels, wallClockNow()) : refuelingFormValues(refueling),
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
                placeRefusal(
                    formApi,
                    fieldOfError,
                    { error: result.error, message: refuelingsErrorMessage(t, result.error, result.details) },
                    { testId: 'refueling-error', containerId: toastContainerId }
                );
                return;
            }
            await onSaved();
        }
    });

    // Once the User has placed, moved or removed the pin, a position the device finds later is ignored.
    const pinTouched = useRef(false);
    const locationStatus = useCurrentLocation(refueling === null, (location) => {
        if (!pinTouched.current) {
            form.setFieldValue('location', location);
        }
    });
    const fallbackCenter = useLatestLocation(vehicleId);

    const fuel = useSelector(form.store, (state) => state.values.fuel);
    const price = useSelector(form.store, (state) => typedUnitPrice(state.values.totalCost, state.values.amount));
    const unit = FUEL_UNIT[fuel];
    const modalKey = refueling === null ? 'refuelings.addModal' : 'refuelings.editModal';

    return (
        <FormModal
            data-testid='refueling-modal'
            open
            size='large'
            title={t(`${modalKey}.title`)}
            confirmLabel={t(`${modalKey}.confirm`)}
            onSubmit={() => form.handleSubmit()}
            onCancel={onCancel}
            toastContainerId={toastContainerId}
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
                <p
                    data-testid='refueling-unit-price'
                    aria-live='polite'
                >
                    {price === null
                        ? t('refuelings.form.unitPriceUnknown')
                        : t('refuelings.form.unitPrice', { price: formatUnitPrice(price, fuel) })}
                </p>
                <Column colspan={2}>
                    <form.Field name='location'>
                        {(field) => (
                            // The hint keeps the same gap below the map, or below the remove button, as the button has below the map.
                            <div className='flex flex-col gap-sm'>
                                <LocationPicker
                                    testId='refueling-location'
                                    value={field.state.value}
                                    fallbackCenter={fallbackCenter}
                                    onPlace={(location) => {
                                        pinTouched.current = true;
                                        field.handleChange(location);
                                    }}
                                    onRemove={() => {
                                        pinTouched.current = true;
                                        field.handleChange(null);
                                    }}
                                />
                                <p
                                    data-testid='refueling-location-hint'
                                    className='text-sm text-secondary'
                                    aria-live='polite'
                                >
                                    {locationHint(t, field.state.value, locationStatus)}
                                </p>
                            </div>
                        )}
                    </form.Field>
                </Column>
            </Grid>
        </FormModal>
    );
}

/** What the hint under the map says: the pin's Location and how to move it, or how to place one. */
function locationHint(t: TFunction, location: Location | null, status: CurrentLocationStatus): string {
    if (location !== null) {
        return t('refuelings.form.locationPlaced', { location: formatLocation(location) });
    }
    if (status === 'locating') {
        return t('refuelings.form.locationLocating');
    }
    return t(status === 'unavailable' ? 'refuelings.form.locationUnavailable' : 'refuelings.form.locationNone');
}

/**
 * The Location of the Vehicle's latest Refueling that has one, where the map starts when there is no pin. Until it is
 * known, and when it cannot be loaded, the map shows all of Slovakia: nothing else depends on it, so a failure is not
 * reported.
 */
function useLatestLocation(vehicleId: string): Location | null {
    const [location, setLocation] = useState<Location | null>(null);
    useEffect(() => {
        let active = true;
        void runAction(() => latestLocationFn({ data: { vehicleId } })).then((result) => {
            if (active && result.ok) {
                setLocation(result.value);
            }
        });
        return () => {
            active = false;
        };
    }, [vehicleId]);
    return location;
}
