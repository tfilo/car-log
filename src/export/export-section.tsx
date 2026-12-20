import { ArrowDownTrayIcon } from '@heroicons/react/16/solid';
import { Button, Flex, Notice, Section } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';

/**
 * The Export on the Profile page: a link that downloads the User's Backup. Without any Vehicle there is nothing to
 * export, so the button is disabled and a hint says why.
 */
export function ExportSection({ hasVehicles }: { hasVehicles: boolean }) {
    const { t } = useTranslation();

    return (
        <Section
            title={t('export.title')}
            hasBorder
        >
            <Notice data-testid='export-intro'>{t('export.intro')}</Notice>
            <Flex>
                {hasVehicles ? (
                    <Button
                        as='a'
                        href='/backup-export'
                        download
                        icon={ArrowDownTrayIcon}
                        data-testid='export-download'
                    >
                        {t('export.download')}
                    </Button>
                ) : (
                    <Button
                        icon={ArrowDownTrayIcon}
                        disabled
                        data-testid='export-download'
                    >
                        {t('export.download')}
                    </Button>
                )}
            </Flex>
            {!hasVehicles && <p className='text-sm text-secondary'>{t('export.noVehicles')}</p>}
        </Section>
    );
}
