import { useEffect, useEffectEvent, useState } from 'react';
import type { Location } from '../refuelings/refuelings.schema';
import { toLocation } from './location';

/** How long to wait for a position once the User has allowed it. */
const TIMEOUT_MS = 10_000;

/** Where asking the device for its position stands: still waiting, found, or not given (refused, no GPS, too slow). */
export type CurrentLocationStatus = 'off' | 'locating' | 'found' | 'unavailable';

/**
 * Asks the browser once for the device's current position, through the standard Geolocation API, while `enabled`, and
 * passes it to `onFound`. The browser asks the User's permission the first time; a refusal, a device without a
 * position, or no fix within 10 s ends it with no position.
 */
export function useCurrentLocation(enabled: boolean, onFound: (location: Location) => void): CurrentLocationStatus {
    const [status, setStatus] = useState<CurrentLocationStatus>(enabled ? 'locating' : 'off');
    const found = useEffectEvent((position: GeolocationPosition) => {
        setStatus('found');
        onFound(toLocation({ lat: position.coords.latitude, lng: position.coords.longitude }));
    });

    useEffect(() => {
        if (!enabled) {
            return;
        }
        let active = true;
        new Promise<GeolocationPosition>((resolve, reject) => {
            if (!('geolocation' in navigator)) {
                reject(new Error('This browser has no Geolocation API'));
                return;
            }
            navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: true,
                timeout: TIMEOUT_MS,
                maximumAge: 60_000
            });
        }).then(
            (position) => {
                if (active) {
                    found(position);
                }
            },
            () => {
                if (active) {
                    setStatus('unavailable');
                }
            }
        );
        return () => {
            active = false;
        };
    }, [enabled]);

    return status;
}
