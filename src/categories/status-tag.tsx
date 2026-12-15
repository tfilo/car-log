import { Tag } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { ServiceStatus } from './service-status';

/** How each Service status looks: every status but OK needs attention, and Overdue most. */
const statusTagVariant = {
    [ServiceStatus.OK]: 'outline',
    [ServiceStatus.DUE_SOON]: 'primary',
    [ServiceStatus.OVERDUE]: 'danger',
    [ServiceStatus.NEVER_RECORDED]: 'secondary'
} as const;

/** A Category's Service status as a Tag, or nothing without a Service interval. */
export function StatusTag({ status, testId }: Readonly<{ status: ServiceStatus | undefined; testId: string }>) {
    const { t } = useTranslation();
    if (status === undefined) {
        return null;
    }
    return (
        <Tag
            data-testid={testId}
            label={t(`categories.serviceStatus.${status}`)}
            variant={statusTagVariant[status]}
        />
    );
}
