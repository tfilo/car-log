// The URL of an image the bundler copies into the build, such as Leaflet's marker icon.
declare module '*.png' {
    const url: string;
    export default url;
}
