import { useRouter } from '@tanstack/react-router';
import { Column, Flex, Grid, List, Notice, Section, useAppForm } from '@tfilo/tope-ui';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { showToast } from '../components/toast';
import { runAction } from '../run-action';
import { vehicleName } from '../vehicles/vehicle-name';
import type { ImportIssue } from './import-check';
import { importRefuelingLogFn } from './import.functions';
import { importFileInputSchema } from './import.schema';

/** Where a problem is in the file, such as `Vozidlo 2 (Škoda Fabia), tankovanie 3, pole amount`. */
function issueLocation(t: TFunction, issue: ImportIssue, vehicleNames: readonly (string | null)[]): string {
    if (issue.vehicle === null) {
        return [t('import.where.file'), ...(issue.field === null ? [] : [t('import.where.field', { field: issue.field })])].join(', ');
    }
    const number = issue.vehicle + 1;
    const name = vehicleNames[issue.vehicle];
    return [
        name ? t('import.where.vehicleNamed', { number, name }) : t('import.where.vehicle', { number }),
        ...(issue.record === null ? [] : [t(`import.where.${issue.record.kind}`, { number: issue.record.index + 1 })]),
        ...(issue.field === null ? [] : [t('import.where.field', { field: issue.field })])
    ].join(', ');
}

/** The manufacturer and model of each Vehicle in the file, where the file has them, to name the Vehicle a problem is in. */
function vehicleNamesOf(content: string): (string | null)[] {
    let data: unknown;
    try {
        data = JSON.parse(content);
    } catch {
        return [];
    }
    const vehicles: unknown = typeof data === 'object' && data !== null && 'vehicles' in data ? data.vehicles : null;
    if (!Array.isArray(vehicles)) {
        return [];
    }
    return vehicles.map((vehicle: unknown) => {
        const { manufacturer, model } = (typeof vehicle === 'object' && vehicle !== null ? vehicle : {}) as Record<string, unknown>;
        return typeof manufacturer === 'string' && typeof model === 'string' ? vehicleName({ manufacturer, model }).trim() || null : null;
    });
}

/**
 * Imports a Refueling Log export on the Profile page: its Vehicles are added as new Vehicles of the User. A refused
 * file imports nothing, and the problems in it are listed under the form.
 */
export function ImportForm() {
    const { t } = useTranslation();
    const router = useRouter();
    const [issues, setIssues] = useState<string[]>([]);

    const form = useAppForm({
        defaultValues: { file: null as File | null },
        onSubmit: async ({ value, formApi }) => {
            setIssues([]);
            const content = await value.file!.text();
            const result = await runAction(() => importRefuelingLogFn({ data: { content } }));
            if (!result.ok) {
                const vehicleNames = vehicleNamesOf(content);
                setIssues((result.details ?? []).map((issue) => `${issueLocation(t, issue, vehicleNames)}: ${issue.message}`));
                showToast('error', t(`import.errors.${result.error}`), { testId: 'import-error' });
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
                            validators={{ onChange: importFileInputSchema }}
                        >
                            {(field) => (
                                <field.FileInput
                                    data-testid='import-file'
                                    label={t('import.file')}
                                    accept='application/json,.json'
                                    required
                                />
                            )}
                        </form.AppField>
                        <p className='text-sm text-secondary'>{t('import.fileHint')}</p>
                    </Column>
                </Grid>
                {issues.length > 0 && (
                    <Notice
                        data-testid='import-issues'
                        variant='danger'
                    >
                        <strong>{t('import.issuesTitle', { count: issues.length })}</strong>
                        <List
                            data-testid='import-issues-list'
                            items={issues}
                        />
                    </Notice>
                )}
                <Flex>
                    <form.AppForm>
                        <form.SubscribeButton data-testid='import-submit'>{t('import.submit')}</form.SubscribeButton>
                    </form.AppForm>
                </Flex>
            </Section>
        </form>
    );
}
