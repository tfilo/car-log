# HEIC photos are decoded with heic-decode before sharp

A **Vehicle's** profile picture may be a HEIC photo, the default format of iPhone cameras. sharp's prebuilt binaries read HEIF only when it holds AV1 (AVIF); they cannot decode the HEVC that HEIC photos use, because of HEVC's patents. So `src/vehicles/vehicle-picture.server.ts` recognises a HEIC upload by its content (sharp's metadata reports `format: 'heif'` and `compression: 'hevc'`). It decodes the photo with `heic-decode`, libheif compiled to WebAssembly, and gives sharp the bare RGBA pixels to resize and save as WebP. JPEG, PNG and WebP go to sharp unchanged.

## Why

- It works with `npm install` alone, on every platform sharp's prebuilt binaries support. Nothing needs to be compiled, and no system library has to be installed on the server or in CI.
- libheif applies the photo's rotation and mirroring as it decodes, and returns only pixels. So no EXIF, GPS or other metadata can reach the stored picture.

## Considered Options

- **Build sharp against a system libvips with libde265**: rejected. Every server and CI runner would need the right libvips and HEVC decoder, and an `npm install` that quietly falls back to the prebuilt binaries would break HEIC uploads without any error.
- **Refuse HEIC**: rejected. Issue #3 (story 40) asks for HEIC, and it is what most phone photos are.

## Consequences

- A HEIC photo is decoded fully into memory before sharp sees it. Measured, that takes about 13 bytes a pixel: libheif's working memory plus the RGBA copy handed to sharp. A 29 KB HEIC of 121 megapixels needed 1.5 GB. So every picture, in any format, is limited to 30 megapixels as well as 10 MB. The limit is checked from the file's header before anything is decoded, and keeps one HEIC decode at about 400 MB. JPEG, PNG and WebP would cope with far more, because sharp does not hold the whole picture in memory, but one limit for every format is simpler to explain. It refuses the 48-megapixel photos that recent iPhones take in their highest-resolution mode, while their default 12 and 24 megapixel photos are accepted.
- WebAssembly decoding is slower than native libvips. That is acceptable for one picture per **Vehicle**.
- heic-decode uses the first top-level image libheif lists in the file. A photo that holds several images (a burst, for example) keeps only that one.
- AVIF uploads are refused, like any other format outside JPEG, PNG, WebP and HEIC.
