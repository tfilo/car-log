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
        <div className='flex items-start justify-between gap-md'>
            <div className='min-w-none flex-1 wrap-anywhere'>
                <div className='flex flex-wrap justify-between gap-md font-bold'>
                    <span>{title}</span>
                    {aside !== undefined && <span className='whitespace-nowrap'>{aside}</span>}
                </div>
                {children !== undefined && <div className='mt-sm flex flex-col gap-sm *:text-sm *:text-secondary'>{children}</div>}
            </div>
            {/* Pulled up so the icon buttons line up with the bold first line rather than hang below it. */}
            {actions !== undefined && <div className='mt-[-6px] flex shrink-0 flex-row'>{actions}</div>}
        </div>
    );
}
