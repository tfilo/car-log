/* eslint-disable react-refresh/only-export-components */
import { PlusIcon } from '@heroicons/react/16/solid';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { Button, Card, Column, createColumns, Flex, Grid, Notice, Page, Section, Table } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { StatusTag } from '../../categories/status-tag';
import { dashboardFn } from '../../dashboard/dashboard.functions';
import type { AttentionItem, Dashboard, VehicleSummary } from '../../dashboard/dashboard.server';
import { formatCost, formatOdometer } from '../../format';
import { runAction } from '../../run-action';
import { NoVehicles } from '../../vehicles/no-vehicles';
import { vehiclePictureUrl } from '../../vehicles/vehicle-picture-url';
import { vehiclesErrorKey } from '../../vehicles/vehicles-error-key';

// Nástenka: the User's first page. At the top, every Category that needs attention across their Vehicles; below, a
// read-only summary of each Vehicle with quick-add buttons. Clicking a summary opens Tankovanie with that Vehicle.
export const Route = createFileRoute('/_authenticated/')({
    loader: () => runAction(() => dashboardFn()),
    component: DashboardPage
});

function vehicleName(vehicle: Pick<VehicleSummary, 'manufacturer' | 'model'>) {
    return `${vehicle.manufacturer} ${vehicle.model}`;
}

function DashboardPage() {
    const { t } = useTranslation();
    const result = Route.useLoaderData();

    return (
        <Page
            data-testid='dashboard'
            title={t('dashboard.title')}
        >
            {!result.ok ? (
                <Notice
                    variant='danger'
                    data-testid='dashboard-error'
                >
                    {t(vehiclesErrorKey(result.error))}
                </Notice>
            ) : result.value.vehicles.length === 0 ? (
                <NoVehicles testIdPrefix='dashboard' />
            ) : (
                <DashboardContent dashboard={result.value} />
            )}
        </Page>
    );
}

/** An attention panel row: the Category, with the name of its Vehicle. */
type AttentionRow = AttentionItem & { vehicleName: string };

function DashboardContent({ dashboard }: Readonly<{ dashboard: Dashboard }>) {
    const { t } = useTranslation();
    const router = useRouter();
    const names = new Map(dashboard.vehicles.map((vehicle) => [vehicle.id, vehicleName(vehicle)]));
    const rows: AttentionRow[] = dashboard.attention.map((item) => ({ ...item, vehicleName: names.get(item.vehicleId) ?? '' }));

    const columns = createColumns<AttentionRow>([
        { header: t('dashboard.attention.columns.vehicle'), accessor: 'vehicleName' },
        { header: t('dashboard.attention.columns.category'), accessor: 'categoryName' },
        {
            header: t('dashboard.attention.columns.status'),
            accessor: 'status',
            cell: (row) => (
                <StatusTag
                    testId={`dashboard-attention-status-${row.categoryId}`}
                    status={row.status}
                />
            )
        }
    ]);

    /** The latest Odometer reading, the Cost per 100 km over the last 12 months and the Categories needing attention. */
    const describe = (vehicle: VehicleSummary) =>
        [
            t('dashboard.summary.odometer', {
                odometer: vehicle.latestOdometer === null ? t('dashboard.summary.unknown') : formatOdometer(vehicle.latestOdometer)
            }),
            t('dashboard.summary.costPer100Km', {
                cost: vehicle.costPer100Km === null ? t('dashboard.summary.unknown') : formatCost(vehicle.costPer100Km)
            }),
            t('dashboard.summary.attention', { count: vehicle.attentionCount })
        ].join(' · ');

    return (
        <>
            <Section title={t('dashboard.attention.title')}>
                {rows.length > 0 ? (
                    <Table
                        data-testid='dashboard-attention'
                        columns={columns}
                        data={rows}
                        // The Category's Expenses are where it is recorded again.
                        onRowClick={(row) => router.navigate({ to: '/expenses', search: { vehicleId: row.vehicleId } })}
                    />
                ) : (
                    <Notice
                        variant='success'
                        data-testid='dashboard-attention-none'
                    >
                        {t('dashboard.attention.none')}
                    </Notice>
                )}
            </Section>
            <Section title={t('dashboard.vehicles')}>
                <Grid data-testid='dashboard-vehicles'>
                    {dashboard.vehicles.map((vehicle) => (
                        // A Card holds no buttons, so the quick-add buttons sit under it in the same cell.
                        <Column
                            key={vehicle.id}
                            className='flex flex-col gap-sm'
                        >
                            <Card
                                data-testid={`dashboard-vehicle-${vehicle.id}`}
                                title={vehicleName(vehicle)}
                                description={describe(vehicle)}
                                imageUrl={vehicle.pictureId ? vehiclePictureUrl(vehicle.pictureId) : undefined}
                                onClick={() => router.navigate({ to: '/refuelings', search: { vehicleId: vehicle.id } })}
                            />
                            <Flex>
                                <Button
                                    data-testid={`dashboard-add-refueling-${vehicle.id}`}
                                    icon={PlusIcon}
                                    variant='outline'
                                    aria-label={t('dashboard.addRefuelingFor', { name: vehicleName(vehicle) })}
                                    onClick={() => router.navigate({ to: '/refuelings', search: { vehicleId: vehicle.id, add: true } })}
                                >
                                    {t('dashboard.addRefueling')}
                                </Button>
                                <Button
                                    data-testid={`dashboard-add-expense-${vehicle.id}`}
                                    icon={PlusIcon}
                                    variant='outline'
                                    aria-label={t('dashboard.addExpenseFor', { name: vehicleName(vehicle) })}
                                    onClick={() => router.navigate({ to: '/expenses', search: { vehicleId: vehicle.id, add: true } })}
                                >
                                    {t('dashboard.addExpense')}
                                </Button>
                            </Flex>
                        </Column>
                    ))}
                </Grid>
            </Section>
        </>
    );
}
