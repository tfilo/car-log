import { useAppForm, type Option } from '@tfilo/tope-ui';

/**
 * A compact Select outside any form, for choosing what a page shows, such as its Vehicle or a filter. tope-ui's Select
 * works only in a form field, so it gets a form of its own. It starts at `value` and calls `onChange` with each choice;
 * give it a `key` that changes with `value` to move it when the value changes from outside.
 */
export function ChoiceSelect({
    value,
    options,
    label,
    onChange,
    'data-testid': testId
}: Readonly<{ value: string; options: Option[]; label: string; onChange: (value: string) => void; 'data-testid': string }>) {
    const form = useAppForm({ defaultValues: { choice: value } });
    return (
        <form.AppField
            name='choice'
            listeners={{ onChange: ({ value: chosen }) => onChange(chosen) }}
        >
            {(field) => (
                <field.Select
                    data-testid={testId}
                    label={label}
                    compact
                    options={options}
                />
            )}
        </form.AppField>
    );
}
