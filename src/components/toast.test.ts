import { renderToStaticMarkup } from 'react-dom/server';
import { toast } from 'react-toastify';
import { beforeEach, expect, it, vi } from 'vitest';
import { showToast } from './toast';

vi.mock('react-toastify', () => ({ toast: vi.fn() }));

beforeEach(() => {
    vi.mocked(toast).mockClear();
});

it('showToast lists every detail under the message of an error, which stays until closed', () => {
    showToast('error', 'Refused.', { testId: 'import-error', details: ['First problem.', 'Second problem.'] });

    const [content, options] = vi.mocked(toast).mock.lastCall!;
    const html = renderToStaticMarkup(content as React.ReactElement);
    expect(html).toMatch(/data-testid="import-error".*Refused\..*data-testid="import-error-details".*First problem\..*Second problem\./s);
    expect(options).toMatchObject({ type: 'error', autoClose: false, role: 'alert' });
});
