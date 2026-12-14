import type { ReactNode } from 'react';

type MobileRowProps = Readonly<{
    /** What the row is, in bold at its top left. */
    title: ReactNode;
    /** A short value shown in bold at the top right, kept on one line. */
    aside?: ReactNode;
    /** The row's action buttons, at its right edge. */
    actions?: ReactNode;
    /** The other details, one smaller, secondary line each (usually `<p>` elements). */
    children?: ReactNode;
}>;

/** One row of a Table laid out for phones and other narrow screens: for the Table's `renderMobileRow`. */
export function MobileRow({ title, aside, actions, children }: MobileRowProps) {
    return (
        // Two columns: the first line and the actions share the grid's first row and are centred on it, however tall the
        // first line is (a Tag makes it taller than text); the details go below the first line only.
        <div className='grid grid-cols-[1fr_auto] items-center gap-x-md'>
            <div className='flex min-w-none flex-wrap items-center justify-between gap-md font-bold wrap-anywhere'>
                <span>{title}</span>
                {aside !== undefined && <span className='whitespace-nowrap'>{aside}</span>}
            </div>
            {/* Takes no height, so the buttons centre on the first line without making it taller: they stick out evenly. */}
            {actions !== undefined && <div className='flex h-none flex-row items-center'>{actions}</div>}
            {children !== undefined && <div className='col-start-1 mt-sm flex flex-col gap-sm *:text-sm *:text-secondary'>{children}</div>}
        </div>
    );
}
