import type { ComponentProps, ReactNode } from 'react';
import { Notice } from '@tfilo/tope-ui';

/**
 * A Notice that appears after an action, such as a saved change or a refusal. Notice itself is not announced to
 * screen readers, so this one sits in a live region: `alert` for a warning or an error, `status` otherwise.
 */
export function LiveNotice({
    variant = 'success',
    children,
    'data-testid': testId
}: Readonly<{ variant?: ComponentProps<typeof Notice>['variant']; children: ReactNode; 'data-testid'?: string }>) {
    return (
        <div role={variant === 'warning' || variant === 'danger' ? 'alert' : 'status'}>
            <Notice
                variant={variant}
                data-testid={testId}
            >
                {children}
            </Notice>
        </div>
    );
}
