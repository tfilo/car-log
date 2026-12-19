// The map of Štatistiky: a pin for each Refueling in the range that has a Location, gathered into clusters where they
// are close together.
import { Notice, Section } from '@tfilo/tope-ui';
import { useEffect, useEffectEvent, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { formatCost, formatDateTime } from '../format';
import { latLng, loadLeaflet, markerIcon, PIN_ZOOM, TILE_OPTIONS, TILE_URL } from '../map/leaflet';
import { formatAmount } from '../refuelings/refuelings-format';
import type { RefuelingPin } from './statistics.server';

export function RefuelingsMap({ pins }: Readonly<{ pins: RefuelingPin[] }>) {
    const { t } = useTranslation();

    return (
        <Section title={t('statistics.charts.locations')}>
            {pins.length === 0 ? (
                <Notice data-testid='statistics-no-locations'>{t('statistics.charts.noLocations')}</Notice>
            ) : (
                <PinsMap pins={pins} />
            )}
        </Section>
    );
}

function PinsMap({ pins }: Readonly<{ pins: RefuelingPin[] }>) {
    const { t } = useTranslation();
    const container = useRef<HTMLDivElement>(null);
    // The lines of a pin's popup: its date and time, Fuel, amount and total cost.
    const popupLines = useEffectEvent((pin: RefuelingPin) => [
        formatDateTime(pin.dateTime),
        t(`vehicles.fuel.${pin.fuel}`),
        formatAmount(pin.amount, pin.fuel),
        formatCost(pin.totalCost)
    ]);
    const pinLabel = useEffectEvent((pin: RefuelingPin) => formatDateTime(pin.dateTime));

    useEffect(() => {
        const element = container.current;
        if (element === null) {
            return;
        }
        let remove: (() => void) | null = null;
        let cancelled = false;
        void loadLeaflet().then(({ L, MarkerClusterGroup }) => {
            if (cancelled) {
                return;
            }
            const map = L.map(element);
            L.tileLayer(TILE_URL, TILE_OPTIONS).addTo(map);
            const icon = markerIcon(L);
            const cluster = new MarkerClusterGroup({ showCoverageOnHover: false });
            cluster.addLayers(
                pins.map((pin) => {
                    const label = pinLabel(pin);
                    return L.marker(latLng(pin.location), { icon, alt: label, title: label }).bindPopup(() => popup(popupLines(pin)));
                })
            );
            map.addLayer(cluster);
            map.fitBounds(cluster.getBounds(), { padding: [24, 24], maxZoom: PIN_ZOOM });
            const observer = new ResizeObserver(() => map.invalidateSize());
            observer.observe(element);
            remove = () => {
                observer.disconnect();
                map.remove();
            };
        });
        return () => {
            cancelled = true;
            remove?.();
        };
    }, [pins]);

    return (
        <div
            ref={container}
            data-testid='statistics-locations-map'
            role='region'
            aria-label={t('statistics.charts.locationsMap')}
            className='z-0 h-[24rem] w-full rounded-md border'
        />
    );
}

/** A popup's content: one line per text, built as text so nothing in it is read as HTML. */
function popup(lines: string[]): HTMLElement {
    const content = document.createElement('div');
    for (const line of lines) {
        const row = document.createElement('div');
        row.textContent = line;
        content.append(row);
    }
    return content;
}
