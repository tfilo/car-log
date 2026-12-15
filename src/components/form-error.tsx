import { LiveNotice } from './live-notice';

/** A message about the whole form, such as a refused login, shown above the form's buttons. */
export function FormError({ message, 'data-testid': testId = 'form-error' }: Readonly<{ message: unknown; 'data-testid'?: string }>) {
    if (typeof message !== 'string' || message === '') {
        return null;
    }
    return (
        <LiveNotice
            variant='danger'
            data-testid={testId}
        >
            {message}
        </LiveNotice>
    );
}
