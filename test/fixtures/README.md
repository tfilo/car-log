# Test fixtures

Files the tests read: uploads, and the certificate of the test SMTP server. sharp creates JPEG, PNG and WebP pictures
inside the tests; only HEIC needs a file, because sharp's prebuilt binaries cannot write HEVC.

| File                         | What it is                                                                                                      | Used by                                                                                        |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `vehicle.heic`               | 400 × 200 HEIC, rotated 90° on display (200 × 400 upright), EXIF with `Make: TestCam` and GPS                   | `src/vehicles/vehicle-picture.server.test.ts`, `src/vehicles/heic-decoder.server.test.ts`, e2e |
| `over-64-megapixels.heic`    | 8001 × 8000 HEIC of one colour, just over `MAX_PIXELS`                                                          | `src/vehicles/vehicle-picture.server.test.ts`, `src/vehicles/heic-decoder.server.test.ts`      |
| `smtp-localhost.crt`, `.key` | Self-signed certificate for `localhost` and its private key, valid for 100 years. Test-only, trusted by nothing | `test/smtp-server.ts`                                                                          |

## Rebuilding the SMTP certificate

```bash
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 36500 -subj /CN=localhost \
    -addext subjectAltName=DNS:localhost -keyout test/fixtures/smtp-localhost.key -out test/fixtures/smtp-localhost.crt
```

## Rebuilding the HEIC files

`heif-enc` comes with libheif's example tools (`sudo apt-get install -y libheif-examples` on Debian). Run from the
repository root, so that `node` finds sharp in `node_modules`:

```bash
dir=$(mktemp -d)

node -e "
const sharp = require('sharp');
sharp({ create: { width: 400, height: 200, channels: 3, background: { r: 30, g: 120, b: 200 } } })
    .jpeg()
    .withExif({
        IFD0: { Make: 'TestCam' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '48/1 8/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '17/1 6/1 0/1' }
    })
    .toFile('$dir/vehicle.jpg');
sharp({ create: { width: 8001, height: 8000, channels: 3, background: { r: 30, g: 120, b: 200 } } })
    .jpeg()
    .toFile('$dir/over-64-megapixels.jpg');
"
heif-enc -q 30 --rotate-cw 90 "$dir/vehicle.jpg" -o test/fixtures/vehicle.heic
heif-enc -q 10 "$dir/over-64-megapixels.jpg" -o test/fixtures/over-64-megapixels.heic
```

`heif-enc` copies the JPEG's EXIF into the HEIC, so `vehicle.heic` carries the metadata the upload must strip. Its
`--rotate-cw 90` stores the rotation as a HEIF transformation, which the decoder applies.
