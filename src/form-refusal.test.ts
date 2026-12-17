import { FieldApi, FormApi } from '@tanstack/react-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { showToast } from './components/toast';
import { placeRefusal } from './form-refusal';
import { UNEXPECTED } from './run-action';

vi.mock('./components/toast', () => ({ showToast: vi.fn() }));

type Code = 'TOO_LOW' | 'DUPLICATE' | 'FUEL_GONE' | 'NOT_FOUND' | typeof UNEXPECTED;

const fieldOfError = { TOO_LOW: 'odometer', DUPLICATE: 'dateTime', FUEL_GONE: 'fuel' } as const;

/**
 * A form like the Refueling one, whose `fuel` field is not on screen. The server answers each submit with the next of
 * `answers`: a code it refuses with, or `null` when it accepts.
 */
function openForm(...answers: (Code | null)[]) {
    const server = vi.fn<(values: unknown) => Code | null>(() => answers.shift() ?? null);
    const form = new FormApi({
        defaultValues: { odometer: '100', dateTime: '2026-03-01T10:00', fuel: 'PETROL' },
        validators: {
            onChange: ({ value }) => (value.dateTime === '' ? { fields: { dateTime: 'required' } } : undefined)
        },
        onSubmit: ({ value, formApi }) => {
            const error = server(value);
            if (error !== null) {
                placeRefusal(
                    formApi,
                    fieldOfError,
                    { error, message: `message of ${error}` },
                    { testId: 'test-error', containerId: 'modal' }
                );
            }
        }
    });
    form.mount();
    const odometer = new FieldApi({ form, name: 'odometer' });
    const dateTime = new FieldApi({ form, name: 'dateTime' });
    odometer.mount();
    dateTime.mount();
    return { form, odometer, dateTime, server };
}

describe('placeRefusal', () => {
    beforeEach(() => {
        vi.mocked(showToast).mockClear();
    });

    it('shows a refusal under its field and blocks submitting the same values again', async () => {
        const { form, odometer, dateTime, server } = openForm('TOO_LOW');

        await form.handleSubmit();
        expect(odometer.state.meta.errors).toEqual(['message of TOO_LOW']);
        expect(dateTime.state.meta.errors).toEqual([]);
        expect(showToast).not.toHaveBeenCalled();

        await form.handleSubmit();
        expect(server).toHaveBeenCalledTimes(1);
        expect(odometer.state.meta.errors).toEqual(['message of TOO_LOW']);
    });

    it('clears the refusal when another field changes, so the form can be submitted again', async () => {
        const { form, odometer, dateTime, server } = openForm('TOO_LOW');
        await form.handleSubmit();

        dateTime.handleChange('2026-02-01T10:00');
        expect(odometer.state.meta.errors).toEqual([]);

        await form.handleSubmit();
        expect(server).toHaveBeenCalledTimes(2);
    });

    it('clears the refusal when its own field changes', async () => {
        const { form, odometer, server } = openForm('TOO_LOW');
        await form.handleSubmit();

        odometer.handleChange('200');
        expect(odometer.state.meta.errors).toEqual([]);

        await form.handleSubmit();
        expect(server).toHaveBeenCalledTimes(2);
    });

    it('keeps the refusal when the User only moves between fields', async () => {
        const { form, odometer, dateTime, server } = openForm('TOO_LOW');
        await form.handleSubmit();

        odometer.handleBlur();
        dateTime.handleBlur();
        expect(odometer.state.meta.errors).toEqual(['message of TOO_LOW']);

        await form.handleSubmit();
        expect(server).toHaveBeenCalledTimes(1);

        dateTime.handleChange('2026-02-01T10:00');
        expect(odometer.state.meta.errors).toEqual([]);
    });

    it('shows a second refusal after a fix, which can be fixed as well', async () => {
        const { form, odometer, dateTime, server } = openForm('TOO_LOW', 'DUPLICATE');
        await form.handleSubmit();
        dateTime.handleChange('2026-02-01T10:00');

        await form.handleSubmit();
        expect(odometer.state.meta.errors).toEqual([]);
        expect(dateTime.state.meta.errors).toEqual(['message of DUPLICATE']);

        odometer.handleChange('200');
        expect(dateTime.state.meta.errors).toEqual([]);
        await form.handleSubmit();
        expect(server).toHaveBeenCalledTimes(3);
    });

    it("keeps another field's validation error when it clears the refusal", async () => {
        const { form, odometer, dateTime } = openForm('TOO_LOW');
        await form.handleSubmit();

        dateTime.handleChange('');
        expect(odometer.state.meta.errors).toEqual([]);
        expect(dateTime.state.meta.errors).toEqual(['required']);

        odometer.handleChange('200');
        expect(dateTime.state.meta.errors).toEqual(['required']);
    });

    it.each([
        ['a refusal about no field', 'NOT_FOUND'],
        ['an unexpected failure', UNEXPECTED],
        ['a refusal about a field that is not on screen', 'FUEL_GONE']
    ] as const)('shows %s in a toast and lets the User submit again', async (_, error) => {
        const { form, server } = openForm(error);

        await form.handleSubmit();
        expect(showToast).toHaveBeenCalledExactlyOnceWith('error', `message of ${error}`, {
            testId: 'test-error',
            containerId: 'modal'
        });

        await form.handleSubmit();
        expect(server).toHaveBeenCalledTimes(2);
    });

    it('shows a refusal in a toast once its field has left the screen', async () => {
        const { form, server } = openForm('FUEL_GONE');
        const unmountFuel = new FieldApi({ form, name: 'fuel' }).mount();
        unmountFuel();

        await form.handleSubmit();
        expect(showToast).toHaveBeenCalledOnce();

        await form.handleSubmit();
        expect(server).toHaveBeenCalledTimes(2);
    });

    it('does not accept a field the form does not have', () => {
        const { form } = openForm();
        const refuse = () =>
            placeRefusal(
                form,
                // @ts-expect-error -- 'odometr' is a typo; the typecheck fails if it is ever accepted.
                { TOO_LOW: 'odometr' },
                { error: 'TOO_LOW', message: '' },
                { testId: 'test-error' }
            );
        expect(refuse).not.toThrow();
    });
});
