import { TrashIcon } from '@heroicons/react/16/solid';
import { Button } from '@tfilo/tope-ui';
import type * as Leaflet from 'leaflet';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Location } from '../refuelings/refuelings.schema';
import { latLng, loadLeaflet, markerIcon, PIN_ZOOM, SLOVAKIA_BOUNDS, TILE_OPTIONS, TILE_URL, type LeafletModules } from './leaflet';
import { toLocation } from './location';

/** The map, once Leaflet has loaded in the browser. */
type LoadedMap = { L: LeafletModules['L']; map: Leaflet.Map };

/**
 * A map to place a Location on: a click places the pin or moves it there, and the pin can be dragged. With no pin it
 * centres on `fallbackCenter`, or shows all of Slovakia. `onPlace` is called for every change the User makes.
 */
export function LocationPicker({
    value,
    fallbackCenter,
    onPlace,
    onRemove,
    testId
}: Readonly<{
    value: Location | null;
    fallbackCenter: Location | null;
    onPlace: (location: Location) => void;
    onRemove: () => void;
    testId: string;
}>) {
    const { t } = useTranslation();
    const container = useRef<HTMLDivElement>(null);
    const [loaded, setLoaded] = useState<LoadedMap | null>(null);
    const pin = useRef<Leaflet.Marker | null>(null);
    const place = useEffectEvent((at: Leaflet.LatLng) => onPlace(toLocation(at.wrap())));
    const pinLabel = t('refuelings.form.locationPin');

    // Creates the map once Leaflet has loaded, and removes it when the picker goes away.
    useEffect(() => {
        const element = container.current;
        if (element === null) {
            return;
        }
        let remove: (() => void) | null = null;
        let cancelled = false;
        void loadLeaflet().then(({ L }) => {
            if (cancelled) {
                return;
            }
            const map = L.map(element).fitBounds(SLOVAKIA_BOUNDS);
            L.tileLayer(TILE_URL, TILE_OPTIONS).addTo(map);
            map.on('click', (event) => place(event.latlng));
            // A modal grows into place, so the map measures its box again whenever it changes.
            const observer = new ResizeObserver(() => map.invalidateSize());
            observer.observe(element);
            remove = () => {
                observer.disconnect();
                map.remove();
            };
            setLoaded({ L, map });
        });
        return () => {
            cancelled = true;
            remove?.();
            pin.current = null;
        };
    }, []);

    // Puts the pin where `value` says, or takes it away.
    useEffect(() => {
        if (loaded === null) {
            return;
        }
        const { L, map } = loaded;
        if (value === null) {
            pin.current?.remove();
            pin.current = null;
            return;
        }
        if (pin.current === null) {
            const marker = L.marker(latLng(value), { draggable: true, icon: markerIcon(L), alt: pinLabel, title: pinLabel, autoPan: true });
            marker.on('dragend', () => place(marker.getLatLng()));
            pin.current = marker.addTo(map);
            map.setView(latLng(value), Math.max(map.getZoom(), PIN_ZOOM));
        } else {
            pin.current.setLatLng(latLng(value));
        }
    }, [loaded, value, pinLabel]);

    // With no pin, shows the fallback centre once it is known. Only then, not when the pin is removed later: the User
    // may have moved the map since.
    const centreOnFallback = useEffectEvent((map: Leaflet.Map, center: Location) => {
        if (value === null) {
            map.setView(latLng(center), PIN_ZOOM);
        }
    });
    useEffect(() => {
        if (loaded !== null && fallbackCenter !== null) {
            centreOnFallback(loaded.map, fallbackCenter);
        }
    }, [loaded, fallbackCenter]);

    return (
        <div className='flex flex-col gap-sm'>
            <div
                ref={container}
                data-testid={testId}
                aria-label={t('refuelings.form.locationMap')}
                role='region'
                className='z-0 h-[16rem] w-full rounded-md border'
            />
            {value !== null && (
                <div>
                    <Button
                        data-testid={`${testId}-remove`}
                        type='button'
                        variant='outline'
                        icon={TrashIcon}
                        onClick={onRemove}
                    >
                        {t('refuelings.form.locationRemove')}
                    </Button>
                </div>
            )}
        </div>
    );
}
