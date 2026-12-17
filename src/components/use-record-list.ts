import type { TFunction } from 'i18next';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ActionResult } from '../action-result';
import { runAction, type UNEXPECTED } from '../run-action';
import { showOutcome } from './toast';

/** Rows on one page of the list. */
export const PAGE_SIZE = 20;

/** Columns of numbers align to the right and keep each value, with its unit, on one line. */
export const NUMBER_COLUMN = 'text-right whitespace-nowrap';

/** The open form: adding a new record, or editing a stored one. */
export type OpenForm<Item> = { kind: 'add' } | { kind: 'edit'; item: Item };

type RecordListOptions<Item, E extends string> = Readonly<{
    /** Names the page in its toasts' test ids, such as `refuelings`. */
    page: string;
    /** Loads one page of the list. Keep it stable (`useCallback`): a new one, such as for another filter, starts again from page 1. */
    loadPage: (page: number, pageSize: number) => Promise<ActionResult<{ items: Item[]; total: number }, E, unknown>>;
    deleteItem: (item: Item) => Promise<ActionResult<void, E, unknown>>;
    /** The translated message of a refused or failed action. Keep it stable, like `loadPage`. */
    errorMessage: (t: TFunction, error: E | typeof UNEXPECTED) => string;
    /** The translated message that the record was deleted. */
    deletedMessage: (item: Item) => string;
    /** Opens the add form at once, as a quick-add button on Nástenka asks (`add` in the URL). */
    startAdding: boolean;
    /** Drops `add` from the URL, so going back or reloading does not open the add form again. */
    stopAdding: () => void;
}>;

/**
 * The state of a page that lists a Vehicle's records a page at a time, where the User adds, edits and deletes them: what
 * the Table loads, the open form, and the record whose deletion waits for a confirmation. The page keeps what is its
 * own: columns, filter, form and texts.
 */
export function useRecordList<Item, E extends string>({
    page: outcomePage,
    loadPage,
    deleteItem,
    errorMessage,
    deletedMessage,
    startAdding,
    stopAdding
}: RecordListOptions<Item, E>) {
    const { t } = useTranslation();
    const [openForm, setOpenForm] = useState<OpenForm<Item> | null>(startAdding ? { kind: 'add' } : null);
    const [deleting, setDeleting] = useState<Item | null>(null);
    const [total, setTotal] = useState<number | null>(null);
    // Raised after every change, so the list loads again from its first page.
    const [listReloads, setListReloads] = useState(0);
    const reloadList = () => setListReloads((count) => count + 1);

    const fetchPage = useCallback(
        async (page: number, pageSize: number) => {
            const outcome = await runAction(() => loadPage(page, pageSize));
            if (!outcome.ok) {
                showOutcome(outcomePage, { kind: 'error', message: errorMessage(t, outcome.error) });
                // The Table then offers to try again.
                throw new Error(outcome.error);
            }
            setTotal(outcome.value.total);
            return { data: outcome.value.items, page, pageSize, totalRecords: outcome.value.total };
        },
        // `listReloads` is read only to load the list again after a change: the Table starts over when it gets a new `onFetch`.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [outcomePage, loadPage, errorMessage, listReloads, t]
    );

    const closeForm = () => {
        setOpenForm(null);
        if (startAdding) {
            stopAdding();
        }
    };

    /** Closes the confirmation `Modal` and, if the User confirmed, deletes the record. */
    const confirmDelete = async (confirm: boolean) => {
        const item = deleting;
        setDeleting(null);
        if (!confirm || item === null) {
            return;
        }
        const outcome = await runAction(() => deleteItem(item));
        showOutcome(
            outcomePage,
            outcome.ok ? { kind: 'success', message: deletedMessage(item) } : { kind: 'error', message: errorMessage(t, outcome.error) }
        );
        // Also after a refusal: the record was most likely deleted elsewhere.
        reloadList();
    };

    return {
        /** How many records match, over all pages; null until the list has loaded. */
        total,
        /** For the Table's `onFetch`. */
        fetchPage,
        /** Loads the list again from its first page, after a change. */
        reloadList,
        openForm,
        setOpenForm,
        closeForm,
        /** The record the User is asked to confirm deleting. */
        deleting,
        setDeleting,
        confirmDelete
    };
}
