import type { ReactNode } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { Content, LoadingOverlay } from '@tfilo/tope-ui';

/**
 * The area below the header where the routed page is shown. While the router loads a different location, the old page
 * is covered by a loader and cannot be used. Reloading the same location, for example after a save, shows no loader.
 */
export function PageArea({ children }: Readonly<{ children: ReactNode }>) {
    const loading = useRouterState({
        select: (state) =>
            state.status === 'pending' && state.resolvedLocation !== undefined && state.location.href !== state.resolvedLocation.href
    });

    return (
        <Content>
            <div className='relative'>
                <div
                    inert={loading}
                    aria-busy={loading}
                >
                    {children}
                </div>
                <LoadingOverlay
                    active={loading}
                    data-testid='page-loading'
                />
            </div>
        </Content>
    );
}
