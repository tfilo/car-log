import { TrashIcon } from '@heroicons/react/16/solid';
import { Button } from '@tfilo/tope-ui';

type DeleteButtonProps = Readonly<{
    /** The translated label: the icon's accessible name and tooltip. */
    label: string;
    onClick: () => void;
    disabled?: boolean;
    'data-testid'?: string;
}>;

/**
 * The icon-only button that deletes one row or item. It only asks: the confirmation `Modal` it opens carries the danger
 * styling, so the button itself stays `transparent`.
 */
export function DeleteButton({ label, onClick, disabled, 'data-testid': testId }: DeleteButtonProps) {
    return (
        <Button
            data-testid={testId}
            icon={TrashIcon}
            variant='transparent'
            showChildren={false}
            disabled={disabled}
            onClick={onClick}
        >
            {label}
        </Button>
    );
}
