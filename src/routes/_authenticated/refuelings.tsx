/* eslint-disable react-refresh/only-export-components */
import { PencilIcon, PlusIcon, TrashIcon } from '@heroicons/react/16/solid';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { Button, Flex, Modal, Page, Table, Tag, createColumns, useAppForm } from '@tfilo/tope-ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormError } from '../../components/form-error';
import type { Fuel } from '../../generated/prisma/enums';
import { RefuelingFormModal } from '../../refuelings/refueling-form-modal';
import { refuelingsErrorMessage } from '../../refuelings/refuelings-error-message';
import { formatAmount, formatCost, formatDateTime, formatOdometer, formatUnitPrice } from '../../refuelings/refuelings-format';
import { deleteRefuelingFn, listRefuelingsFn } from '../../refuelings/refuelings.functions';
import { refuelingsSearchSchema } from '../../refuelings/refuelings.schema';
import type { RefuelingListItem } from '../../refuelings/refuelings.server';
import { runAction } from '../../run-action';
import { FUEL_UNIT } from '../../vehicles/fuel';
import { VehicleSelector } from '../../vehicles/vehicle-selector';
import { vehiclesErrorKey } from '../../vehicles/vehicles-error-key';
import { listVehiclesFn } from '../../vehicles/vehicles.functions';
import type { VehicleListItem } from '../../vehicles/vehicles.server';

// Tankovanie: the Refuelings of the selected Vehicle, newest first, a page at a time, optionally of one Fuel. The User
// adds, edits and deletes them here. The selected Vehicle lives in the URL (`vehicleId`); without one, the User's first
// Vehicle is shown.
export const Route = createFileRoute('/_authenticated/refuelings')({
    validateSearch: refuelingsSearchSchema,
    loader: () => runAction(() => listVehiclesFn()),
    component: RefuelingsPage
});

/** Rows on one page of the list. */
const PAGE_SIZE = 20;

/** The Fuel filter's value for Refuelings of every Fuel. */
const ALL_FUELS = 'ALL';

/** What the page tells the User after an action: a confirmation, or why it failed. */
type Notice = { kind: 'success' | 'error'; message: string };

/** The open form: a new Refueling, or one being edited. */
type Editing = { refueling: RefuelingListItem | null };

function RefuelingsPage() {
    const { t } = useTranslation();
    const result = Route.useLoaderData();
    const { vehicleId } = Route.useSearch();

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
            ) : result.value.length === 0 ? (
                <NoVehicles />
            ) : (
                <SelectedVehicle
                    vehicles={result.value}
                    // A Vehicle that is gone, or someone else's, falls back to the first one too.
                    vehicle={result.value.find(({ id }) => id === vehicleId) ?? result.value[0]}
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

/** The Refuelings of one Vehicle. Mounted afresh for each Vehicle, so its Fuel filter and messages start over. */
function SelectedVehicle({ vehicles, vehicle }: Readonly<{ vehicles: VehicleListItem[]; vehicle: VehicleListItem }>) {
    return (
        <VehicleRefuelings
            key={vehicle.id}
            vehicles={vehicles}
            vehicle={vehicle}
        />
    );
}

function VehicleRefuelings({ vehicles, vehicle }: Readonly<{ vehicles: VehicleListItem[]; vehicle: VehicleListItem }>) {
    const { t } = useTranslation();
    const navigate = Route.useNavigate();
    const [fuel, setFuel] = useState<Fuel | null>(null);
    const [editing, setEditing] = useState<Editing | null>(null);
    const [deleting, setDeleting] = useState<RefuelingListItem | null>(null);
    const [notice, setNotice] = useState<Notice | null>(null);
    const [total, setTotal] = useState<number | null>(null);
    // Raised after every change, so the list loads again from its first page.
    const [version, setVersion] = useState(0);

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
        // `version` is read only to load the list again after a change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [vehicle.id, fuel, version, t]
    );

    const changed = (message: string) => {
        setNotice({ kind: 'success', message });
        setVersion((current) => current + 1);
    };

    const remove = async (refueling: RefuelingListItem) => {
        setNotice(null);
        const outcome = await runAction(() => deleteRefuelingFn({ data: { refuelingId: refueling.id } }));
        if (outcome.ok) {
            changed(t('refuelings.deleted', { dateTime: formatDateTime(refueling.dateTime) }));
        } else {
            setNotice({ kind: 'error', message: refuelingsErrorMessage(t, outcome.error) });
            setVersion((current) => current + 1);
        }
    };

    const several = vehicle.fuels.length > 1;
    const columns = createColumns<RefuelingListItem>([
        { header: t('refuelings.columns.dateTime'), accessor: 'dateTime', formatter: formatDateTime },
        ...(several
            ? [{ header: t('refuelings.columns.fuel'), accessor: 'fuel' as const, formatter: (value: Fuel) => t(`vehicles.fuel.${value}`) }]
            : []),
        {
            header: t('refuelings.columns.amount'),
            accessor: 'amount',
            additionalClassName: 'text-right whitespace-nowrap',
            cell: (row) => formatAmount(row.amount, FUEL_UNIT[row.fuel])
        },
        {
            header: t('refuelings.columns.totalCost'),
            accessor: 'totalCost',
            additionalClassName: 'text-right whitespace-nowrap',
            formatter: formatCost
        },
        {
            header: t('refuelings.columns.unitPrice'),
            accessor: 'unitPrice',
            additionalClassName: 'text-right whitespace-nowrap',
            cell: (row) => formatUnitPrice(row.unitPrice, FUEL_UNIT[row.fuel])
        },
        {
            header: t('refuelings.columns.odometer'),
            accessor: 'odometer',
            additionalClassName: 'text-right whitespace-nowrap',
            formatter: formatOdometer
        },
        {
            header: t('refuelings.columns.marks'),
            accessor: 'fullTank',
            cell: (row) => (
                <Flex>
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
                </Flex>
            )
        },
        {
            header: t('refuelings.columns.actions'),
            accessor: 'id',
            additionalClassName: 'w-none whitespace-nowrap border-l text-right sticky right-none bg-white',
            cell: (row) => (
                <Flex>
                    <Button
                        data-testid={`refuelings-edit-${row.id}`}
                        icon={PencilIcon}
                        variant='transparent'
                        showChildren={false}
                        onClick={() => {
                            setNotice(null);
                            setEditing({ refueling: row });
                        }}
                    >
                        {t('refuelings.edit')}
                    </Button>
                    <Button
                        data-testid={`refuelings-delete-${row.id}`}
                        icon={TrashIcon}
                        variant='transparent'
                        showChildren={false}
                        onClick={() => setDeleting(row)}
                    >
                        {t('refuelings.delete')}
                    </Button>
                </Flex>
            )
        }
    ]);

    return (
        <>
            <Flex justify='between'>
                <Flex>
                    <VehicleSelector
                        vehicles={vehicles}
                        selectedId={vehicle.id}
                        onSelect={(selected) => void navigate({ search: { vehicleId: selected } })}
                    />
                    {several && (
                        <FuelFilter
                            fuels={vehicle.fuels}
                            onSelect={setFuel}
                        />
                    )}
                </Flex>
                <Button
                    data-testid='refuelings-add'
                    icon={PlusIcon}
                    onClick={() => {
                        setNotice(null);
                        setEditing({ refueling: null });
                    }}
                >
                    {t('refuelings.add')}
                </Button>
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
            />
            {total === 0 && <p data-testid='refuelings-empty'>{t('refuelings.empty')}</p>}
            {editing && (
                <RefuelingFormModal
                    vehicleId={vehicle.id}
                    fuels={vehicle.fuels}
                    refueling={editing.refueling}
                    onCancel={() => setEditing(null)}
                    onSaved={async () => {
                        const added = editing.refueling === null;
                        setEditing(null);
                        changed(t(added ? 'refuelings.added' : 'refuelings.updated'));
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

/** Shows the Refuelings of every Fuel, or of one. Only for a Vehicle with several Fuels. */
function FuelFilter({ fuels, onSelect }: Readonly<{ fuels: Fuel[]; onSelect: (fuel: Fuel | null) => void }>) {
    const { t } = useTranslation();
    const form = useAppForm({ defaultValues: { fuel: ALL_FUELS as string } });
    return (
        <form.AppField
            name='fuel'
            listeners={{ onChange: ({ value }) => onSelect(value === ALL_FUELS ? null : (value as Fuel)) }}
        >
            {(field) => (
                <field.Select
                    data-testid='refuelings-fuel-filter'
                    label={t('refuelings.fuelFilter')}
                    compact
                    options={[
                        { value: ALL_FUELS, label: t('refuelings.allFuels') },
                        ...fuels.map((fuel) => ({ value: fuel, label: t(`vehicles.fuel.${fuel}`) }))
                    ]}
                />
            )}
        </form.AppField>
    );
}
