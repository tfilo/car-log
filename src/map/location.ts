import type { Location } from '../refuelings/refuelings.schema';

/** The decimals a Location is stored with: about 10 cm. */
const DECIMALS = 6;

const round = (degrees: number) => Number(degrees.toFixed(DECIMALS));

/** A Location from a point in degrees, rounded to what is stored. */
export function toLocation({ lat, lng }: Readonly<{ lat: number; lng: number }>): Location {
    return { latitude: round(lat), longitude: round(lng) };
}

const degrees = new Intl.NumberFormat('sk-SK', { minimumFractionDigits: DECIMALS, maximumFractionDigits: DECIMALS });

/** A Location the sk-SK way: `48,148598; 17,107748`. */
export function formatLocation(location: Location): string {
    return `${degrees.format(location.latitude)}; ${degrees.format(location.longitude)}`;
}
