import { describe, expect, it } from 'vitest';
import { formatLocation, toLocation } from './location';

describe('toLocation', () => {
    it('rounds a point to the 6 decimals a Location is stored with', () => {
        expect(toLocation({ lat: 48.1485984999, lng: -17.1077485001 })).toEqual({ latitude: 48.148598, longitude: -17.107749 });
    });
});

describe('formatLocation', () => {
    it('writes a Location the sk-SK way, with decimal commas', () => {
        expect(formatLocation({ latitude: 48.1486, longitude: 17.107748 })).toBe('48,148600; 17,107748');
    });
});
