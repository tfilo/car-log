/* eslint-disable react-refresh/only-export-components */
import { BanknotesIcon, BeakerIcon } from '@heroicons/react/16/solid';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { createColumns, Grid, Notice, Page, Section, Table } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import type { ServiceRemaining } from '../../categories/service-status';
import { StatusTag } from '../../categories/status-tag';
import { MobileRow } from '../../components/mobile-row';
import { dashboardFn } from '../../dashboard/dashboard.functions';
import type { AttentionItem, Dashboard, VehicleSummary } from '../../dashboard/dashboard.server';
import { formatCost, formatOdometer } from '../../format';
import { runAction } from '../../run-action';
import { NoVehicles } from '../../vehicles/no-vehicles';
import { vehicleName } from '../../vehicles/vehicle-name';
import { vehiclePictureUrl } from '../../vehicles/vehicle-picture-url';
import { vehiclesErrorKey } from '../../vehicles/vehicles-error-key';

// Nástenka: the User's first page. At the top, every Category that needs attention across their Vehicles; below, a
// read-only summary of each Vehicle with quick-add buttons. Clicking a summary opens Tankovanie with that Vehicle.
export const Route = createFileRoute('/_authenticated/')({
    loader: () => runAction(() => dashboardFn()),
    component: DashboardPage
});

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

/** An attention panel row, of plain values: the Category, the name of its Vehicle and what is left of its interval as text. */
type AttentionRow = Omit<AttentionItem, 'remaining'> & { vehicleName: string; remaining: string };

function DashboardContent({ dashboard }: Readonly<{ dashboard: Dashboard }>) {
    const { t } = useTranslation();
    const router = useRouter();
    const names = new Map(dashboard.vehicles.map((vehicle) => [vehicle.id, vehicleName(vehicle)]));

    /** The km and days left, or by how much each part is over, such as `zostáva 500 km · prekročené o 3 dni`. */
    const remainingText = ({ km, days }: ServiceRemaining): string =>
        [
            km === null
                ? null
                : t(km < 0 ? 'dashboard.attention.remaining.kmOver' : 'dashboard.attention.remaining.kmLeft', {
                      km: formatOdometer(Math.abs(km))
                  }),
            days === null
                ? null
                : t(days < 0 ? 'dashboard.attention.remaining.daysOver' : 'dashboard.attention.remaining.daysLeft', {
                      count: Math.abs(days)
                  })
        ]
            .filter((part) => part !== null)
            .join(' · ');

    const rows: AttentionRow[] = dashboard.attention.map((item) => ({
        ...item,
        vehicleName: names.get(item.vehicleId) ?? '',
        remaining: remainingText(item.remaining)
    }));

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
        },
        { header: t('dashboard.attention.columns.remaining'), accessor: 'remaining', additionalClassName: 'whitespace-nowrap' }
    ]);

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
                        renderMobileRow={(row) => (
                            <MobileRow
                                title={row.categoryName}
                                aside={
                                    <StatusTag
                                        // Both layouts are in the page at once, so the Tag needs its own test id.
                                        testId={`dashboard-attention-status-mobile-${row.categoryId}`}
                                        status={row.status}
                                    />
                                }
                            >
                                <p>{row.vehicleName}</p>
                                {row.remaining !== '' && <p>{row.remaining}</p>}
                            </MobileRow>
                        )}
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
            <Grid
                data-testid='dashboard-vehicles'
                maxRows={2}
            >
                {dashboard.vehicles.map((vehicle) => (
                    <VehicleSummarySection
                        key={vehicle.id}
                        vehicle={vehicle}
                    />
                ))}
            </Grid>
        </>
    );
}

/**
 * One Vehicle's summary: its quick-add buttons next to its name, then its picture, if any, and its figures. Clicking the
 * picture or the figures opens Tankovanie with the Vehicle. A button holds only phrasing content, so its figures are
 * `<span>`s, each on its own line in the button's column.
 */
function VehicleSummarySection({ vehicle }: Readonly<{ vehicle: VehicleSummary }>) {
    const { t } = useTranslation();
    const router = useRouter();
    const name = vehicleName(vehicle);
    const unknown = t('dashboard.summary.unknown');

    return (
        <Section
            title={name}
            actions={[
                {
                    icon: BeakerIcon,
                    title: t('dashboard.addRefuelingFor', { name }),
                    onClick: () => router.navigate({ to: '/refuelings', search: { vehicleId: vehicle.id, add: true } })
                },
                {
                    icon: BanknotesIcon,
                    title: t('dashboard.addExpenseFor', { name }),
                    onClick: () => router.navigate({ to: '/expenses', search: { vehicleId: vehicle.id, add: true } })
                }
            ]}
        >
            <button
                type='button'
                data-testid={`dashboard-vehicle-${vehicle.id}`}
                aria-label={t('dashboard.openRefuelings', { name })}
                className='flex cursor-pointer flex-col gap-sm rounded-md text-left hover:bg-secondary-extra-light focus-visible:outline-2 focus-visible:outline-primary'
                onClick={() => router.navigate({ to: '/refuelings', search: { vehicleId: vehicle.id } })}
            >
                {vehicle.pictureId && (
                    <img
                        data-testid={`dashboard-vehicle-picture-${vehicle.id}`}
                        src={vehiclePictureUrl(vehicle.pictureId)}
                        alt={t('vehicles.picture.alt', { name })}
                        className='h-auto w-full rounded-md'
                    />
                )}
                <span>
                    {t('dashboard.summary.odometer', {
                        odometer: vehicle.latestOdometer === null ? unknown : formatOdometer(vehicle.latestOdometer)
                    })}
                </span>
                <span>
                    {t('dashboard.summary.costPer100Km', {
                        cost: vehicle.costPer100Km === null ? unknown : formatCost(vehicle.costPer100Km)
                    })}
                </span>
                <span>{t('dashboard.summary.attention', { count: vehicle.attentionCount })}</span>
            </button>
        </Section>
    );
}
