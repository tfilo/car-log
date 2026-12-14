/* eslint-disable react-refresh/only-export-components */
import { PlusIcon, TrashIcon } from '@heroicons/react/16/solid';
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { Button, Flex, Modal, Page, Table, Tag, createColumns } from '@tfilo/tope-ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChoiceSelect } from '../../components/choice-select';
import { FormError } from '../../components/form-error';
import type { Fuel } from '../../generated/prisma/enums';
import { RefuelingFormModal } from '../../refuelings/refueling-form-modal';
import { refuelingsErrorMessage } from '../../refuelings/refuelings-error-message';
import { formatAmount, formatCost, formatDateTime, formatOdometer, formatUnitPrice } from '../../refuelings/refuelings-format';
import { deleteRefuelingFn, listRefuelingsFn } from '../../refuelings/refuelings.functions';
import { refuelingsSearchSchema } from '../../refuelings/refuelings.schema';
import type { RefuelingListItem } from '../../refuelings/refuelings.server';
import { runAction } from '../../run-action';
import { VehicleSelector } from '../../vehicles/vehicle-selector';
import { vehiclesErrorKey } from '../../vehicles/vehicles-error-key';
import { listVehiclesFn } from '../../vehicles/vehicles.functions';
import type { VehicleListItem } from '../../vehicles/vehicles.server';

// Tankovanie: the Refuelings of the selected Vehicle, newest first, a page at a time, optionally of one Fuel. The User
// adds, edits and deletes them here. The selected Vehicle lives in the URL (`vehicleId`). Without one, or with one that
// is gone or someone else's, the page moves to the User's first Vehicle, so the URL always names the Vehicle shown.
export const Route = createFileRoute('/_authenticated/refuelings')({
    validateSearch: refuelingsSearchSchema,
    loaderDeps: ({ search }) => ({ vehicleId: search.vehicleId }),
    loader: async ({ deps }) => {
        const result = await runAction(() => listVehiclesFn());
        const first = result.ok ? result.value.at(0) : undefined;
        if (result.ok && first && !result.value.some(({ id }) => id === deps.vehicleId)) {
            throw redirect({ to: '/refuelings', search: { vehicleId: first.id }, replace: true });
        }
        return result;
    },
    component: RefuelingsPage
});

/** Rows on one page of the list. */
const PAGE_SIZE = 20;

/** Columns of numbers align to the right and keep each value, with its unit, on one line. */
const NUMBER_COLUMN = 'text-right whitespace-nowrap';

/** The Fuel filter's value for Refuelings of every Fuel. */
const ALL_FUELS = 'ALL';

/** What the page tells the User after an action: a confirmation, or why it failed. */
type Notice = { kind: 'success' | 'error'; message: string };

/** The open Refueling form: adding a new Refueling, or editing a stored one. */
type OpenForm = { kind: 'add' } | { kind: 'edit'; refueling: RefuelingListItem };

function RefuelingsPage() {
    const { t } = useTranslation();
    const result = Route.useLoaderData();
    const { vehicleId } = Route.useSearch();
    // The loader has made sure the URL names one of the User's Vehicles, if they have any.
    const vehicle = result.ok ? result.value.find(({ id }) => id === vehicleId) : undefined;

    return (
        <Page
            data-testid='refuelings'
            title={t('refuelings.title')}
        >
            {!result.ok ? (
                <FormError
                    data-testid='refuelings-error'
                    message={t(vehiclesErrorKey(result.error))}
                />
            ) : vehicle === undefined ? (
                <NoVehicles />
            ) : (
                <VehicleRefuelings
                    // Mounted afresh for each Vehicle, so its Fuel filter and messages start over.
                    key={vehicle.id}
                    vehicles={result.value}
                    vehicle={vehicle}
                />
            )}
        </Page>
    );
}

function NoVehicles() {
    const { t } = useTranslation();
    const router = useRouter();
    return (
        <>
            <p data-testid='refuelings-no-vehicles'>{t('refuelings.noVehicles')}</p>
            <Flex>
                <Button
                    data-testid='refuelings-go-to-vehicles'
                    onClick={() => router.navigate({ to: '/vehicles' })}
                >
                    {t('refuelings.goToVehicles')}
                </Button>
            </Flex>
        </>
    );
}

function VehicleRefuelings({ vehicles, vehicle }: Readonly<{ vehicles: VehicleListItem[]; vehicle: VehicleListItem }>) {
    const { t } = useTranslation();
    const navigate = Route.useNavigate();
    const [fuel, setFuel] = useState<Fuel | null>(null);
    const [openForm, setOpenForm] = useState<OpenForm | null>(null);
    const [deleting, setDeleting] = useState<RefuelingListItem | null>(null);
    const [notice, setNotice] = useState<Notice | null>(null);
    const [total, setTotal] = useState<number | null>(null);
    // Raised after every change, so the list loads again from its first page.
    const [listReloads, setListReloads] = useState(0);
    const reloadList = () => setListReloads((count) => count + 1);

    const fetchPage = useCallback(
        async (page: number, pageSize: number) => {
            const outcome = await runAction(() => listRefuelingsFn({ data: { vehicleId: vehicle.id, page, pageSize, fuel } }));
            if (!outcome.ok) {
                setNotice({ kind: 'error', message: refuelingsErrorMessage(t, outcome.error) });
                // The Table then offers to try again.
                throw new Error(outcome.error);
            }
            setTotal(outcome.value.total);
            return { data: outcome.value.items, page, pageSize, totalRecords: outcome.value.total };
        },
        // `listReloads` is read only to load the list again after a change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [vehicle.id, fuel, listReloads, t]
    );

    const remove = async (refueling: RefuelingListItem) => {
        setNotice(null);
        const outcome = await runAction(() => deleteRefuelingFn({ data: { refuelingId: refueling.id } }));
        setNotice(
            outcome.ok
                ? { kind: 'success', message: t('refuelings.deleted', { dateTime: formatDateTime(refueling.dateTime) }) }
                : { kind: 'error', message: refuelingsErrorMessage(t, outcome.error) }
        );
        // Also after a refusal: the Refueling was most likely deleted elsewhere.
        reloadList();
    };

    const hasSeveralFuels = vehicle.fuels.length > 1;
    const columns = createColumns<RefuelingListItem>([
        { header: t('refuelings.columns.dateTime'), accessor: 'dateTime', formatter: formatDateTime },
        ...(hasSeveralFuels
            ? [{ header: t('refuelings.columns.fuel'), accessor: 'fuel' as const, formatter: (value: Fuel) => t(`vehicles.fuel.${value}`) }]
            : []),
        {
            header: t('refuelings.columns.amount'),
            accessor: 'amount',
            additionalClassName: NUMBER_COLUMN,
            cell: (row) => formatAmount(row.amount, row.fuel)
        },
        {
            header: t('refuelings.columns.totalCost'),
            accessor: 'totalCost',
            additionalClassName: NUMBER_COLUMN,
            formatter: formatCost
        },
        {
            header: t('refuelings.columns.unitPrice'),
            accessor: 'unitPrice',
            additionalClassName: NUMBER_COLUMN,
            cell: (row) => formatUnitPrice(row.unitPrice, row.fuel)
        },
        {
            header: t('refuelings.columns.odometer'),
            accessor: 'odometer',
            additionalClassName: NUMBER_COLUMN,
            formatter: formatOdometer
        },
        {
            header: t('refuelings.columns.marks'),
            accessor: 'fullTank',
            cell: (row) => (
                <div className='flex flex-row whitespace-nowrap'>
                    {row.fullTank && (
                        <Tag
                            label={t('refuelings.fullTank')}
                            variant='primary'
                        />
                    )}
                    {row.missed && (
                        <Tag
                            label={t('refuelings.missed')}
                            variant='secondary'
                        />
                    )}
                </div>
            )
        },
        {
            header: t('refuelings.columns.actions'),
            accessor: 'id',
            additionalClassName: 'w-none whitespace-nowrap border-l text-right sticky right-none bg-white',
            cell: (row) => (
                <div className='flex flex-row'>
                    <Button
                        data-testid={`refuelings-delete-${row.id}`}
                        icon={TrashIcon}
                        variant='transparent'
                        showChildren={false}
                        onClick={() => setDeleting(row)}
                    >
                        {t('refuelings.delete')}
                    </Button>
                </div>
            )
        }
    ]);

    return (
        <>
            <Flex direction='column'>
                <Flex>
                    <VehicleSelector
                        vehicles={vehicles}
                        selectedId={vehicle.id}
                        onSelect={(selected) => void navigate({ search: { vehicleId: selected } })}
                    />
                    {hasSeveralFuels && (
                        <ChoiceSelect
                            data-testid='refuelings-fuel-filter'
                            label={t('refuelings.fuelFilter')}
                            value={ALL_FUELS}
                            onChange={(value) => setFuel(vehicle.fuels.find((fuel) => fuel === value) ?? null)}
                            options={[
                                { value: ALL_FUELS, label: t('refuelings.allFuels') },
                                ...vehicle.fuels.map((fuel) => ({ value: fuel, label: t(`vehicles.fuel.${fuel}`) }))
                            ]}
                        />
                    )}
                </Flex>
                <Flex justify='end'>
                    <Button
                        data-testid='refuelings-add'
                        icon={PlusIcon}
                        onClick={() => {
                            setNotice(null);
                            setOpenForm({ kind: 'add' });
                        }}
                    >
                        {t('refuelings.add')}
                    </Button>
                </Flex>
            </Flex>
            {notice?.kind === 'success' && (
                <p
                    role='status'
                    data-testid='refuelings-notice'
                >
                    {notice.message}
                </p>
            )}
            {notice?.kind === 'error' && (
                <FormError
                    data-testid='refuelings-error'
                    message={notice.message}
                />
            )}

            <Table
                data-testid='refuelings-table'
                columns={columns}
                onFetch={fetchPage}
                pageSize={PAGE_SIZE}
                onRowClick={(row) => {
                    setNotice(null);
                    setOpenForm({ kind: 'edit', refueling: row });
                }}
                renderMobileRow={(row) => {
                    return (
                        <div className='flex items-start justify-between gap-md'>
                            <div className='min-w-none flex-1 wrap-anywhere'>
                                <div className='flex flex-wrap justify-between gap-md font-bold'>
                                    <span>
                                        {hasSeveralFuels && t(`vehicles.fuel.${row.fuel}`) + ' · '}
                                        {formatAmount(row.amount, row.fuel)}
                                    </span>
                                    {<span className='whitespace-nowrap'>{formatCost(row.totalCost)}</span>}
                                </div>
                                <div className='mt-sm flex flex-col gap-sm *:text-sm'>
                                    <p className='text-secondary'>{formatDateTime(row.dateTime)}</p>
                                    <p className='text-secondary'>
                                        {t('refuelings.columns.odometer')}: {formatOdometer(row.odometer)}
                                        {row.fullTank && ` · ${t('refuelings.fullTank')}`}
                                        {row.missed && ` · ${t('refuelings.missed')}`}
                                    </p>
                                    <p className='text-secondary'>
                                        {t('refuelings.columns.unitPrice')}: {formatUnitPrice(row.unitPrice, row.fuel)}
                                    </p>
                                </div>
                            </div>
                            <div className='mt-[-6px] shrink-0'>
                                <Button
                                    data-testid={`refuelings-delete-${row.id}`}
                                    icon={TrashIcon}
                                    variant='transparent'
                                    showChildren={false}
                                    onClick={() => setDeleting(row)}
                                >
                                    {t('refuelings.delete')}
                                </Button>
                            </div>
                        </div>
                    );
                }}
            />
            {total === 0 && <p data-testid='refuelings-empty'>{t('refuelings.empty')}</p>}
            {openForm && (
                <RefuelingFormModal
                    vehicleId={vehicle.id}
                    fuels={vehicle.fuels}
                    refueling={openForm.kind === 'edit' ? openForm.refueling : null}
                    onCancel={() => setOpenForm(null)}
                    onSaved={async () => {
                        setOpenForm(null);
                        setNotice({ kind: 'success', message: t(openForm.kind === 'add' ? 'refuelings.added' : 'refuelings.updated') });
                        reloadList();
                    }}
                />
            )}
            <Modal
                data-testid='refuelings-delete-modal'
                openModal={deleting !== null}
                variant='danger'
                title={t('refuelings.deleteModal.title')}
                body={t('refuelings.deleteModal.body', { dateTime: deleting ? formatDateTime(deleting.dateTime) : '' })}
                confirmLabel={t('refuelings.deleteModal.confirm')}
                onClose={async (confirm) => {
                    const refueling = deleting;
                    setDeleting(null);
                    if (confirm && refueling) {
                        await remove(refueling);
                    }
                }}
            />
        </>
    );
}
