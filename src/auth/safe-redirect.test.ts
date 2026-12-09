import { describe, expect, it } from 'vitest';
import { safeRedirect } from './safe-redirect';

describe('safeRedirect', () => {
    it.each(['/', '/vehicles', '/refuelings?vehicleId=abc#top'])('keeps the same-site path %s', (target) => {
        expect(safeRedirect(target)).toBe(target);
    });

    it.each([
        undefined,
        '',
        'vehicles',
        'https://evil.example/',
        '//evil.example/',
        '/\\evil.example/',
        '/\t/evil.example/',
        'javascript:alert(1)',
        ' /vehicles'
    ])('falls back to the dashboard for %j', (target) => {
        expect(safeRedirect(target)).toBe('/');
    });
});
