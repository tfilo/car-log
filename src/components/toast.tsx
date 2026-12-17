import { List } from '@tfilo/tope-ui';
import { toast } from 'react-toastify';

/** How long an info or success toast stays before it closes itself, in milliseconds. */
const AUTO_CLOSE = 5000;

/** info: general information; success: something was saved, created or deleted; warning: it was, but not fully; error: it failed. */
export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export type ToastTarget = {
    /** Test id of the message inside the toast. */
    testId: string;
    /** The ToastContainer to show it in; the one in a modal's form, since the page behind an open modal is inert. */
    containerId?: string;
    /** Items listed under the message, such as every problem found in an imported file; the list has the test id `<testId>-details`. */
    details?: readonly string[];
};

/**
 * Tells the User how an action went. Each action gets its own toast, stacked under the earlier ones, so no message hides
 * another. Info and success close themselves; a warning or an error stays until the User closes it. Errors and warnings
 * interrupt a screen reader (`alert`), the others wait their turn (`status`).
 */
export function showToast(kind: ToastKind, message: string, { testId, containerId, details = [] }: ToastTarget) {
    const closesItself = kind === 'info' || kind === 'success';
    const content = <span data-testid={testId}>{message}</span>;
    toast(
        details.length === 0 ? (
            content
        ) : (
            <div>
                {content}
                <List
                    data-testid={`${testId}-details`}
                    items={[...details]}
                />
            </div>
        ),
        {
            type: kind,
            autoClose: closesItself ? AUTO_CLOSE : false,
            role: closesItself ? 'status' : 'alert',
            containerId
        }
    );
}

/** What a page tells the User after an action. */
export type Outcome = { kind: ToastKind; message: string };

const TEST_ID_SUFFIX = { info: 'notice', success: 'notice', warning: 'warning', error: 'error' } as const;

/** Shows how a page's action went, with the test id `<page>-notice`, `-warning` or `-error`. */
export function showOutcome(page: string, { kind, message }: Outcome) {
    showToast(kind, message, { testId: `${page}-${TEST_ID_SUFFIX[kind]}` });
}
