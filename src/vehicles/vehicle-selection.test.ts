import { describe, expect, it } from 'vitest';
import { selectVehicle } from './vehicle-selection';

const FIRST = { id: '0b8f7a52-1d3e-4c6a-9f20-6b1c2d3e4f50', name: 'Octavia' };
const SECOND = { id: '5e2c9d14-7a6b-4f3e-8d21-0c9b8a7f6e5d', name: 'Fabia' };
const GONE = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';

describe('selectVehicle', () => {
    it('finds no Vehicles when the User has none and the URL names none', () => {
        expect(selectVehicle([], undefined)).toEqual({ kind: 'noVehicles' });
    });

    it('finds no Vehicles when the User has none, though the URL names an old one', () => {
        expect(selectVehicle([], GONE)).toEqual({ kind: 'noVehicles' });
    });

    it('moves to the first Vehicle when the URL names none', () => {
        expect(selectVehicle([FIRST, SECOND], undefined)).toEqual({ kind: 'move', vehicleId: FIRST.id });
    });

    it("moves to the first Vehicle when the URL names one that is not among the User's", () => {
        expect(selectVehicle([FIRST, SECOND], GONE)).toEqual({ kind: 'move', vehicleId: FIRST.id });
    });

    it('selects the Vehicle the URL names, with the whole list, when it is not the first', () => {
        expect(selectVehicle([FIRST, SECOND], SECOND.id)).toEqual({ kind: 'selected', vehicle: SECOND, vehicles: [FIRST, SECOND] });
    });
});
