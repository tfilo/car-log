/* eslint-disable react-refresh/only-export-components */
import { createFileRoute, redirect } from '@tanstack/react-router';
import { Column, Flex, Grid, Notice, Page, Section, useAppForm } from '@tfilo/tope-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChoiceSelect } from '../../components/choice-select';
import { formatCost, formatDate } from '../../format';
import { runAction } from '../../run-action';
import { ConsumptionChart, ExpensesByCategoryChart, MonthlyCostsChart, UnitPriceChart } from '../../statistics/statistics-charts';
import { RefuelingsMap } from '../../statistics/refuelings-map';
import { RangePreset } from '../../statistics/statistics-range';
import { statisticsFn } from '../../statistics/statistics.functions';
import {
    CUSTOM_RANGE,
    customRangeSchema,
    searchRange,
    statisticsSearchSchema,
    type CustomRangeValues,
    type StatisticsSearch
} from '../../statistics/statistics.schema';
import type { VehicleStatistics } from '../../statistics/statistics.server';
import { NoVehicles } from '../../vehicles/no-vehicles';
import { loadSelectedVehicle } from '../../vehicles/selected-vehicle';
import { VehicleSelector } from '../../vehicles/vehicle-selector';
import { vehiclesErrorKey } from '../../vehicles/vehicles-error-key';
import type { VehicleListItem } from '../../vehicles/vehicles.server';

// Štatistiky: the charts and summary tiles of the selected Vehicle over a range. The Vehicle and the range live in the
// URL, so a bookmark keeps both. Without a Vehicle, or with one that is gone or someone else's, the page moves to the
// User's first Vehicle, so the URL always names the Vehicle shown.
export const Route = createFileRoute('/_authenticated/statistics')({
    validateSearch: statisticsSearchSchema,
    loaderDeps: ({ search }) => search,
    loader: async ({ deps }) => {
        const selection = await loadSelectedVehicle(deps.vehicleId);
        if (selection.kind === 'move') {
            throw redirect({ to: '/statistics', search: { ...deps, vehicleId: selection.vehicleId }, replace: true });
        }
        if (selection.kind !== 'selected') {
            return selection;
        }
        const statistics = await runAction(() => statisticsFn({ data: { vehicleId: selection.vehicle.id, range: searchRange(deps) } }));
        return { ...selection, statistics };
    },
    component: StatisticsPage
});

function StatisticsPage() {
    const { t } = useTranslation();
    const selection = Route.useLoaderData();
    const search = Route.useSearch();

    return (
        <Page
            data-testid='statistics'
            title={t('statistics.title')}
        >
            {selection.kind === 'failed' ? (
                <Notice
                    variant='danger'
                    data-testid='statistics-error'
                >
                    {t(vehiclesErrorKey(selection.error))}
                </Notice>
            ) : selection.kind === 'noVehicles' ? (
                <NoVehicles testIdPrefix='statistics' />
            ) : selection.statistics.ok ? (
                <VehicleStatisticsView
                    vehicles={selection.vehicles}
                    vehicle={selection.vehicle}
                    search={search}
                    statistics={selection.statistics.value}
                />
            ) : (
                <Notice
                    variant='danger'
                    data-testid='statistics-error'
                >
                    {t(vehiclesErrorKey(selection.statistics.error))}
                </Notice>
            )}
        </Page>
    );
}

/** The range choices: the presets, then a custom range. */
const RANGE_CHOICES = [...Object.values(RangePreset), CUSTOM_RANGE];

function VehicleStatisticsView({
    vehicles,
    vehicle,
    search,
    statistics
}: Readonly<{ vehicles: VehicleListItem[]; vehicle: VehicleListItem; search: StatisticsSearch; statistics: VehicleStatistics }>) {
    const { t } = useTranslation();
    const navigate = Route.useNavigate();
    const range = searchRange(search);
    const isCustom = typeof range !== 'string';
    // The custom range form, open while the User enters dates, and while a custom range is shown.
    const [customOpen, setCustomOpen] = useState(isCustom);
    const { totals } = statistics;
    const unknown = t('statistics.tiles.unknown');

    return (
        <Flex direction='column'>
            <Flex>
                <VehicleSelector
                    vehicles={vehicles}
                    selectedId={vehicle.id}
                    onSelect={(selected) => void navigate({ search: { ...search, vehicleId: selected } })}
                />
                <ChoiceSelect
                    key={isCustom ? CUSTOM_RANGE : range}
                    data-testid='statistics-range'
                    label={t('statistics.range.label')}
                    value={isCustom ? CUSTOM_RANGE : range}
                    options={RANGE_CHOICES.map((choice) => ({ value: choice, label: t(`statistics.range.${choice}`) }))}
                    onChange={(choice) => {
                        const preset = Object.values(RangePreset).find((value) => value === choice);
                        setCustomOpen(preset === undefined);
                        if (preset !== undefined) {
                            void navigate({ search: { vehicleId: vehicle.id, range: preset } });
                        }
                    }}
                />
            </Flex>
            {customOpen && (
                <CustomRangeForm
                    // Starts afresh from the range shown.
                    key={`${statistics.from}-${statistics.to}`}
                    defaultValues={{ from: statistics.from ?? '', to: statistics.to ?? '' }}
                    onApply={({ from, to }) => void navigate({ search: { vehicleId: vehicle.id, range: CUSTOM_RANGE, from, to } })}
                />
            )}
            <p data-testid='statistics-shown-range'>
                {statistics.from === null || statistics.to === null
                    ? t('statistics.range.allTime')
                    : t('statistics.range.shown', { from: formatDate(statistics.from), to: formatDate(statistics.to) })}
            </p>
            <Grid data-testid='statistics-tiles'>
                <Tile
                    testId='statistics-tile-refuelings'
                    label={t('statistics.tiles.refuelings')}
                    value={formatCost(totals.refuelings)}
                />
                <Tile
                    testId='statistics-tile-expenses'
                    label={t('statistics.tiles.expenses')}
                    value={formatCost(totals.expenses)}
                />
                <Tile
                    testId='statistics-tile-total'
                    label={t('statistics.tiles.total')}
                    value={formatCost(totals.total)}
                />
                <Tile
                    testId='statistics-tile-cost-per-100-km'
                    label={t('statistics.tiles.costPer100Km')}
                    value={totals.costPer100Km === null ? unknown : formatCost(totals.costPer100Km)}
                />
            </Grid>
            {statistics.empty ? (
                <Notice data-testid='statistics-empty'>{t('statistics.empty')}</Notice>
            ) : (
                <Grid maxRows={2}>
                    <Column>
                        <ConsumptionChart
                            months={statistics.months}
                            fuels={statistics.fuels}
                            estimate={statistics.estimate}
                        />
                    </Column>
                    <Column>
                        <UnitPriceChart
                            months={statistics.months}
                            fuels={statistics.fuels}
                        />
                    </Column>
                    <Column>
                        <ExpensesByCategoryChart categories={statistics.expensesByCategory} />
                    </Column>
                    <Column>
                        <MonthlyCostsChart months={statistics.months} />
                    </Column>
                    <Column colspan={2}>
                        <RefuelingsMap pins={statistics.pins} />
                    </Column>
                </Grid>
            )}
        </Flex>
    );
}

/** One headline figure. */
function Tile({ testId, label, value }: Readonly<{ testId: string; label: string; value: string }>) {
    return (
        <Section title={label}>
            <p
                data-testid={testId}
                className='text-headline-4 whitespace-nowrap'
            >
                {value}
            </p>
        </Section>
    );
}

/** The dates of a custom range, applied to the page's URL once both are valid. */
function CustomRangeForm({
    defaultValues,
    onApply
}: Readonly<{ defaultValues: CustomRangeValues; onApply: (range: { from: string; to: string }) => void }>) {
    const { t } = useTranslation();
    const form = useAppForm({
        defaultValues,
        validators: { onChange: customRangeSchema },
        onSubmit: ({ value }) => onApply(customRangeSchema.parse(value))
    });

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                void form.handleSubmit();
            }}
            noValidate
        >
            <Section hasBorder={false}>
                <Grid>
                    <Column>
                        <form.AppField name='from'>
                            {(field) => (
                                <field.DateTimeInput
                                    data-testid='statistics-from'
                                    label={t('statistics.range.from')}
                                    required
                                />
                            )}
                        </form.AppField>
                    </Column>
                    <Column>
                        <form.AppField name='to'>
                            {(field) => (
                                <field.DateTimeInput
                                    data-testid='statistics-to'
                                    label={t('statistics.range.to')}
                                    required
                                />
                            )}
                        </form.AppField>
                    </Column>
                </Grid>
                <Flex>
                    <form.AppForm>
                        <form.SubscribeButton data-testid='statistics-apply'>{t('statistics.range.apply')}</form.SubscribeButton>
                    </form.AppForm>
                </Flex>
            </Section>
        </form>
    );
}
