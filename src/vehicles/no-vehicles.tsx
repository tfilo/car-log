import { useRouter } from '@tanstack/react-router';
import { Button, Flex, Notice } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';

/** What a page that shows one Vehicle at a time says when the User has none yet, with a way to the Vozidlá page. */
export function NoVehicles({ testIdPrefix }: Readonly<{ testIdPrefix: string }>) {
    const { t } = useTranslation();
    const router = useRouter();
    return (
        <>
            <Notice data-testid={`${testIdPrefix}-no-vehicles`}>{t('vehicles.noneToSelect')}</Notice>
            <Flex>
                <Button
                    data-testid={`${testIdPrefix}-go-to-vehicles`}
                    onClick={() => router.navigate({ to: '/vehicles' })}
                >
                    {t('vehicles.goToVehicles')}
                </Button>
            </Flex>
        </>
    );
}
