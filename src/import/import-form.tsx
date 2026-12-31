import { useRouter } from '@tanstack/react-router';
import { Column, Flex, Grid, Notice, Section, useAppForm } from '@tfilo/tope-ui';
import { useTranslation } from 'react-i18next';
import { showToast } from '../components/toast';
import { runAction } from '../run-action';
import { postUpload, UploadPath } from '../upload';
import { importErrorKey } from './import-error-key';
import { importIssueLines } from './import-issue-lines';
import { importFileInputSchema } from './import.schema';
import type { ImportResult } from './import.server';

/**
 * Imports a backup on the Profile page: its Vehicles are added as new Vehicles of the User. A refused
 * file imports nothing, and the problems in it are listed in the error toast.
 */
export function ImportForm({ maxMegabytes }: { maxMegabytes: number }) {
    const { t } = useTranslation();
    const router = useRouter();

    const form = useAppForm({
        defaultValues: { file: null as File | null },
        onSubmit: async ({ value, formApi }) => {
            const file = value.file!;
            const result = await runAction(() => postUpload<ImportResult>(UploadPath.BACKUP, file));
            if (!result.ok) {
                const details = importIssueLines(t, result.details ?? [], await file.text());
                showToast('error', t(importErrorKey(result.error)), { testId: 'import-error', details });
                return;
            }
            formApi.reset();
            showToast('success', t('import.done', result.value), { testId: 'import-done' });
            await router.invalidate();
        }
    });

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                void form.handleSubmit();
            }}
            noValidate
        >
            <Section
                title={t('import.title')}
                hasBorder
            >
                <Notice data-testid='import-intro'>{t('import.intro')}</Notice>
                <Grid maxRows={1}>
                    <Column>
                        <form.AppField
                            name='file'
                            validators={{ onChange: importFileInputSchema(maxMegabytes) }}
                        >
                            {(field) => (
                                <field.FileInput
                                    data-testid='import-file'
                                    label={t('import.file')}
                                    hint={t('import.fileHint', { max: maxMegabytes })}
                                    accept='application/json,.json'
                                    required
                                />
                            )}
                        </form.AppField>
                    </Column>
                </Grid>
                <Flex>
                    <form.AppForm>
                        <form.SubscribeButton data-testid='import-submit'>{t('import.submit')}</form.SubscribeButton>
                    </form.AppForm>
                </Flex>
            </Section>
        </form>
    );
}
