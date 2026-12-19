// leaflet.markercluster 2.0 ships types for Leaflet 2.0 only. With Leaflet 1.9 and @types/leaflet, its README says to
// keep using @types/leaflet.markercluster, which adds the same classes to the `leaflet` module; this points the
// package's named exports at them.
/// <reference types="leaflet.markercluster" />
declare module 'leaflet.markercluster' {
    import type * as L from 'leaflet';

    export const MarkerClusterGroup: typeof L.MarkerClusterGroup;
    export type MarkerClusterGroup = L.MarkerClusterGroup;
}
