// Leaflet for the maps of Locations. Leaflet reads `window` as soon as it loads, so it is only ever loaded in the
// browser, through `loadLeaflet`, never while the server renders a page.
import markerIconRetinaUrl from 'leaflet/dist/images/marker-icon-2x.png';
import markerIconUrl from 'leaflet/dist/images/marker-icon.png';
import markerShadowUrl from 'leaflet/dist/images/marker-shadow.png';
import type { Location } from '../refuelings/refuelings.schema';

/** Leaflet and the marker cluster plugin. */
export type LeafletModules = {
    L: typeof import('leaflet');
    MarkerClusterGroup: typeof import('leaflet.markercluster').MarkerClusterGroup;
};

let loading: Promise<LeafletModules> | null = null;

/** Loads Leaflet and the marker cluster plugin in the browser, once. */
export function loadLeaflet(): Promise<LeafletModules> {
    loading ??= Promise.all([import('leaflet'), import('leaflet.markercluster')]).then(([L, cluster]) => ({
        L,
        MarkerClusterGroup: cluster.MarkerClusterGroup
    }));
    return loading;
}

/** OpenStreetMap's standard tiles, with the attribution its tile usage policy asks for. */
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_OPTIONS = {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
} as const;

/** The zoom a single pin is shown at: a few streets around it. */
export const PIN_ZOOM = 15;

/** All of Slovakia, shown when there is no pin to centre on: south-west and north-east corners. */
export const SLOVAKIA_BOUNDS: [[number, number], [number, number]] = [
    [47.73, 16.83],
    [49.61, 22.57]
];

/**
 * Leaflet's default marker, with its images resolved by the bundler. Leaflet finds its own images through a path in its
 * stylesheet, which a bundled stylesheet breaks.
 */
export function markerIcon(L: LeafletModules['L']) {
    return new L.Icon({
        iconUrl: markerIconUrl,
        iconRetinaUrl: markerIconRetinaUrl,
        shadowUrl: markerShadowUrl,
        iconSize: [25, 41],
        iconAnchor: [12, 41],
        popupAnchor: [1, -34],
        tooltipAnchor: [16, -28],
        shadowSize: [41, 41]
    });
}

/** A Location as Leaflet takes it. */
export function latLng(location: Location): [number, number] {
    return [location.latitude, location.longitude];
}
