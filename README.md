# car-log (Denník vozidla)

car-log is a personal and family vehicle expense tracker with a Slovak user interface. It records refueling, EV charging, maintenance, and other vehicle costs, with statistics and service reminders. The application is developed with AI assistance.

## Deployment

### Images

One `Dockerfile`, built on Docker Hardened Images (`dhi.io/node`), has two targets:

- **`runtime`**, the app. It holds only the built server output (`.output`, with the server dependencies Nitro traced, sharp's native files among them) on the minimal Node image: no shell, no npm, no Prisma CLI. It runs as the non-root user `1000`, listens on port `3000` (`PORT`) and stores vehicle pictures in `/data/uploads` (`UPLOAD_DIR`).
- **`migrate`**, one-shot. It holds the Prisma CLI and `prisma/migrations`, runs `prisma migrate deploy` and exits. With no new migrations it changes nothing, so it can run on every start.

Pulling `dhi.io` images needs `docker login dhi.io` with a Docker account. `@tfilo/tope-ui` comes from GitHub Packages, so the build also needs a token with `read:packages` (see [Development with Compose](#development-with-compose)). It is passed as a build secret, which is mounted only while npm installs packages and never stored in the image:

```sh
export NODE_AUTH_TOKEN=<your token>
docker build --secret id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN --target runtime -t car-log .
docker build --secret id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN --target migrate -t car-log-migrate .
```

The images are built for the platform they are built on; add `--platform linux/arm64` (or `linux/amd64`) to build for another one.

Publishing a GitHub release builds both images and pushes them to one Docker Hub repository, `<DOCKER_USER>/car-log`: the runtime image tagged with the release's tag and `latest` (for example `1.0.0`), the migration image with the same tags ending in `-migrations` (for example `1.0.0-migrations` and `latest-migrations`) (`.github/workflows/docker.yaml`, `linux/amd64` only). The workflow needs two repository secrets: `DOCKER_USER`, the Docker Hub user, and `DOCKER_PASSWORD`, a Docker Hub access token (see below). The same account also pulls the `dhi.io` base images. Create the `car-log` repository on Docker Hub first, or let the first push create it, depending on the account's settings.

Whoever holds that token can replace the images the production server runs, so give it only the permissions the workflow needs:

- For a personal account, create a personal access token with the **Repo Read & Write** permission: enough to pull the base images and push the new ones, but not to delete images or manage repositories. Such a token reaches every repository of the account; it cannot be limited to one.
- For an organization (Docker Team or Business), use an organization access token limited to the `car-log` repository, with the **Image Pull** and **Image Push** scopes, plus read access to public repositories for the base images. `DOCKER_USER` is then the organization's name. Such a token cannot create the repository, so create `car-log` before the first release.
- Use the token only for this workflow, and give it an expiration date.
- The production server only pulls. If the repository is private, log in there with a separate read-only token, never with this one.

### Health check

The runtime image has a built-in `HEALTHCHECK`: every 30 seconds `docker/app/healthcheck.js` calls the app's `GET /health`, which answers `200 ok` only when the app is up **and** its database answers, and `503 unavailable` otherwise. `docker ps` then shows the container as `healthy` or `unhealthy`, and `docker compose up --wait` waits until it is healthy. `/health` needs no login and tells nothing beyond whether the app is ready; a reverse proxy or monitoring can use it too.

### Compose

`compose.production.yaml` is an example production stack. Copy it to the server and put a `.env` beside it with the variables below; Compose reads that file to fill in the stack's `${...}` values.

- `migrate` runs first on every `docker compose -f compose.production.yaml up -d`, and `app` starts only after it exited successfully (`service_completed_successfully`). A failed migration leaves the app stopped, with the reason in `docker compose -f compose.production.yaml logs migrate`. When Docker itself restarts the app (after a reboot, thanks to `restart: unless-stopped`), `migrate` does not run; that is safe, because only a new image brings new migrations, and a new image is started with `up -d`.
- The PostgreSQL database is external: `DATABASE_URL` points at it. The stack runs no database of its own.
- `UPLOAD_DIR` is `/data/uploads` on the `uploads` volume, so pictures survive a new image. Back that volume up together with the database.
- The app's port is published on `127.0.0.1:3000` only, for the reverse proxy on the same host.
- Both services run with only the access they need:
    - `read_only: true` makes the container's root filesystem read-only. The app writes only to the `uploads` volume, which stays writable, and `migrate` needs to write only to the database (it skips Prisma's optional cache in the home folder), so neither needs a writable `/tmp`. If a later version does, add `tmpfs: [/tmp]` to that service: a temporary folder kept in memory.
    - `cap_drop: [ALL]` removes every Linux capability. Both images run as a non-root user and port `3000` is not a privileged port, so they need none.
    - `security_opt: [no-new-privileges:true]` stops a process from gaining more privileges than it started with, for example through a setuid program.
- Both services have a memory, CPU and process limit, so an overloaded or attacked app cannot take down the rest of the host. See [Resource limits](#resource-limits).
- `CAR_LOG_IMAGE` and `CAR_LOG_MIGRATE_IMAGE` choose the images (default `car-log` and `car-log-migrate`), either built on the server or pulled from Docker Hub. Build or pull both from the same commit or release, so the migrations match the app. Give images from Docker Hub by digest; see [Deploying by digest](#deploying-by-digest).

### Deploying by digest

Anyone holding the Docker Hub token can overwrite a tag, `1.0.0` as well as `latest`, with another image. A digest (`sha256:…`) is computed from the image's content, so it always means the same image. In production, set both images in `.env` by digest:

```sh
CAR_LOG_IMAGE=<user>/car-log:1.0.0@sha256:<digest of 1.0.0>
CAR_LOG_MIGRATE_IMAGE=<user>/car-log:1.0.0-migrations@sha256:<digest of 1.0.0-migrations>
```

Docker then pulls exactly that image and ignores the tag, which only tells people which release it is. The two images have different digests.

Take the digests from the release's run of the **Docker** workflow on GitHub: the `Build and push` step of each of the two jobs, `runtime` and `migrate`, prints its image's digest in the `Digest` group near the end of its log. That is the image the workflow built, even if its tag was overwritten later. Docker Hub shows what a tag points at now, which should be the same digest:

```sh
docker buildx imagetools inspect <user>/car-log:1.0.0              # the "Digest" line at the top
docker buildx imagetools inspect <user>/car-log:1.0.0-migrations
```

If the two differ, the tag was changed after the release: do not deploy it before you know why.

To deploy a new release, replace both values and run `docker compose -f compose.production.yaml up -d`. Do not use `latest` in production: it changes with every release, does not say which version is running, and the app and the migrations can end up from different releases.

### Resource limits

`compose.production.yaml` limits what each container may take from the host:

| Service   | Memory                       | CPUs                     | Processes and threads |
| --------- | ---------------------------- | ------------------------ | --------------------- |
| `app`     | `CAR_LOG_MEMORY_LIMIT`, `2g` | `CAR_LOG_CPU_LIMIT`, `1` | 256                   |
| `migrate` | `512m`                       | `1`                      | 256                   |

When the app needs more memory than its limit, the kernel stops only its container, and `restart: unless-stopped` starts it again. Requests running at that moment fail; everything else on the host keeps running. On a host with swap, Docker lets the container use as much swap again as its memory limit before that happens.

The default of `2g` leaves room for the heaviest things the app does, one after another. Measured with the default settings, the app takes about 130 MB when idle and at most:

| What the app does                                                                         | Peak memory |
| ----------------------------------------------------------------------------------------- | ----------- |
| 40 logins at once (4 passwords are hashed at a time, 64 MiB each)                         | 410 MB      |
| One HEIC picture of 64 megapixels, uploaded or in an Import                               | 930 MB      |
| Three such uploads at once                                                                | 1.5 GB      |
| An Import of a 9 MB Backup with only Refuelings (about 47 000)                            | 1.3 GB      |
| An Import of a 9 MB Backup with 40 Vehicle pictures                                       | 280 MB      |
| Four Exports of 24 MB with 120 Vehicle pictures, three of them at once                    | 470 MB      |
| Logins, a HEIC upload, the Import of Refuelings and an Export, repeated one after another | 2.0 GB      |

The Import with only Refuelings is a stress test: it uses that much memory, but saving so many records takes longer than the 5 seconds a database transaction may take, so it fails and nothing is imported. One with 10 000 Refuelings works.

The last case only just fits, and several of the heaviest ones at the same moment can go over the limit. Raise `CAR_LOG_MEMORY_LIMIT` when:

- you raise `ARGON2_MEMORY`: add 4 times the increase, because up to 4 passwords are hashed at once (for `131072`, 128 MiB, add 256 MB);
- you raise `BACKUP_MAX_MB`, because the whole Backup is held in memory while it is checked and saved. Each extra MB takes about 5 MB when it is mostly pictures (a 90 MB Backup peaked at 530 MB), but about 120 MB when it is only records. Node.js uses at most about half of the memory limit, and never more than about 2 GB, for such records, so a Backup with more than about 20 MB of records can stop the app whatever the limit is;
- many Users upload pictures or run an Export or Import at the same time, or the app's container restarts on its own and the host's kernel log (`journalctl -k`) shows that its `node` process was killed for running out of memory, or the app's log ends with `JavaScript heap out of memory`.

Raise `CAR_LOG_CPU_LIMIT` when logins or picture uploads are slow. After changing either, run `docker compose -f compose.production.yaml up -d`.

### Environment variables in production

The app reads the variables described in [Environment variables](#environment-variables), from the container's environment (there is no `.env` inside the image). In `compose.production.yaml`, `DATABASE_URL`, `REGISTRATION_ENABLED`, `APP_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` and `PASSWORD_PEPPER` must be set, or the stack refuses to start; `UPLOAD_DIR` is fixed to the volume. The stack also reads:

| Variable                | Description                                                                       | Default             |
| ----------------------- | --------------------------------------------------------------------------------- | ------------------- |
| `TZ`                    | Time zone the server takes "now" from (ADR-0001)                                  | `Europe/Bratislava` |
| `CAR_LOG_IMAGE`         | Runtime image the stack runs, [by digest](#deploying-by-digest) from Docker Hub   | `car-log`           |
| `CAR_LOG_MIGRATE_IMAGE` | Migration image the stack runs, [by digest](#deploying-by-digest) from Docker Hub | `car-log-migrate`   |
| `CAR_LOG_MEMORY_LIMIT`  | Most memory the app may use, such as `3g` or `1536m`                              | `2g`                |
| `CAR_LOG_CPU_LIMIT`     | Most CPUs the app may use, such as `2` or `0.5`; not more than the host has       | `1`                 |

> **Whoever registers first becomes the Admin.** Do not open the app to the internet before you have registered: follow [First run](#first-run).

### Reverse proxy and login rate limiting

Put the app behind a reverse proxy that terminates HTTPS: the session cookie is `Secure`, so without HTTPS nobody can stay logged in. Set `APP_URL` to the public `https://` address.

The app limits the size of request bodies itself. It counts the bytes as they arrive, so a request without `Content-Length` is limited too:

| Request                                        | Largest body                                | Without a session         |
| ---------------------------------------------- | ------------------------------------------- | ------------------------- |
| `POST /backup-import` (an import)              | `BACKUP_MAX_MB`, 10 MB unless set otherwise | refused before it is read |
| `POST /vehicle-picture-upload` (a picture)     | 10 MB                                       | refused before it is read |
| Anything else, such as a form (`/_serverFn/…`) | 1 MB, refused with `413`                    | the same limit            |

Give the proxy matching limits, as the example below does: 1 MB everywhere, and a little over 10 MB for the two uploads only. Raise the uploads' limit when you raise `BACKUP_MAX_MB`.

The app itself slows down repeated failed logins to one User, whatever addresses they come from; see [Failed logins](#failed-logins). It has no limit per address. That is the proxy's job: it limits how often one address may send forms (login, Registration, "Zabudnuté heslo"), and fail2ban bans addresses that keep hitting that limit. Every form is a `POST` to `/_serverFn/…` (the function ids change with every build) or to one of the two upload paths, so the limit applies to `POST` requests under those paths. An nginx example:

```nginx
# In the http block: one bucket per client address, for POST requests only.
map $request_method $form_limit_key {
    POST    $binary_remote_addr;
    default '';
}
limit_req_zone $form_limit_key zone=forms:10m rate=30r/m;

server {
    listen 443 ssl;
    server_name car-log.example.com;
    # ssl_certificate and ssl_certificate_key here
    client_max_body_size 1m;
    # Browsers then use only HTTPS for this host, for a year. The app sends its other security headers itself.
    add_header Strict-Transport-Security "max-age=31536000" always;

    location /_serverFn/ {
        limit_req zone=forms burst=20 nodelay;
        limit_req_status 429;
        proxy_pass http://127.0.0.1:3000;
        include proxy_params;
    }

    # The uploads: a vehicle picture of up to 10 MB, and an import of up to BACKUP_MAX_MB.
    location ~ ^/(backup-import|vehicle-picture-upload)$ {
        client_max_body_size 11m;
        limit_req zone=forms burst=20 nodelay;
        limit_req_status 429;
        proxy_pass http://127.0.0.1:3000;
        include proxy_params;
    }

    location / {
        proxy_pass http://127.0.0.1:3000;
        include proxy_params;
    }
}
```

The app sends these security headers itself, so do not repeat them in the proxy: a browser applies every `Content-Security-Policy` it receives, and a second one could block what the app needs.

| Header                    | Value                                                                                                  | Sent with                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| `Content-Security-Policy` | Only the app's own files, plus OpenStreetMap's map tiles; a new script nonce for each page; no framing | HTML pages                             |
| `X-Content-Type-Options`  | `nosniff`                                                                                              | every response                         |
| `Referrer-Policy`         | `strict-origin-when-cross-origin`                                                                      | every response                         |
| `Permissions-Policy`      | `geolocation=(self), camera=(), microphone=()`                                                         | every response                         |
| `Cache-Control`           | `private, no-store`: neither the browser nor a proxy keeps a copy                                      | HTML pages and server function answers |

`Strict-Transport-Security` is the proxy's to send, because the proxy terminates HTTPS.

nginx logs every refused request to its error log (`limiting requests, excess: … by zone "forms", client: <address>`), and fail2ban's stock `nginx-limit-req` filter reads exactly that. Enable it in `/etc/fail2ban/jail.local`:

```ini
[nginx-limit-req]
enabled  = true
port     = http,https
logpath  = /var/log/nginx/error.log
findtime = 10m
maxretry = 10
bantime  = 1h
```

Tune `rate`, `burst` and `maxretry` to your Users: a person filling in forms stays far below 30 a minute, while a password-guessing script runs into the limit at once and is banned soon after.

#### Failed logins

The proxy's limit does not stop someone who guesses one User's password from many addresses, so the app counts failed logins itself, in the database:

- After 10 failed logins within 15 minutes, it refuses every login for 1 minute, even one with the right password. The first failure after a wait starts one twice as long, up to 15 minutes. Attempts during a wait do not make it longer. Times are local wall-clock times (ADR-0001), so in a time zone with daylight saving a wait that is running when the clocks go back in autumn ends early instead of lasting an hour longer. A wait from the hour that repeats can apply once more when the clock reaches its time again, for at most a minute longer than the first time.
- A successful login or a new password, whether from a password reset or changed in the Profile, clears the count. "Zabudnuté heslo" works during a wait, so a User who is being attacked can always get in that way. Otherwise the count ends 15 minutes after the last failure, or 15 minutes after the last wait.
- A User's username and email share one count, in any letter case. A username or email that no User has is counted and refused the same way, so a refusal does not tell whether a User exists.
- The login page says "try again later" only to someone who used up the attempts of the very username or email they typed. When the wait was caused through the User's other one, or partly through each, even the right password is refused as a wrong one. Anything else would tell an attacker which email belongs to which username. So the message about a wrong password always adds that the right one may be refused for a while too, and to try again in 15 minutes or use "Zabudnuté heslo".
- What cannot be hidden is that a count starts again early: whoever is guessing at that moment can tell that the User exists and has just logged in or set a new password. Whoever watches the counts of a username and an email start again together can also tell that they belong to one User.
- Anyone who knows a username or an email can cause these waits for its User. That is the price of the limit, and why the waits are short.

These counts do not hold what was typed, only a number made from it with `PASSWORD_PEPPER`. The counts of made-up ones take at most about 130 MB of the database, and a few times that during a flood of failed logins, until PostgreSQL's vacuum removes the dead rows. The hourly [cleanup](#cleanup-of-unusable-data) deletes those that ended.

Each failed login that starts a wait logs `Too many failed logins: refusing more of the same for <n> min`. The line names nobody and does not say whether a User exists. It does not repeat what was typed either, because people sometimes type a password there.

### First run

**Whoever registers first becomes the Admin**, without Approval. If the app is already reachable from the internet, that can be a stranger. So register while the reverse proxy lets in only you, and open it to everyone afterwards:

1. Set up the [reverse proxy](#reverse-proxy-and-login-rate-limiting) so that it accepts only your own address. In nginx, add this to the `server` block; it applies to every `location` in it:

    ```nginx
    # Only until the first Admin exists: your own public address.
    allow 203.0.113.7;
    deny  all;
    ```

    If you also have an IPv6 address, allow it on a second `allow` line. If another proxy or a CDN stands in front of nginx, set the restriction there instead: nginx sees only that proxy's address, and allowing it would let everyone in. Reload nginx, then check from another network, such as a phone on mobile data, that `APP_URL` answers `403 Forbidden`.

    Do not go around the proxy, for example through an SSH tunnel to port `3000`: the verification link in the email leads to `APP_URL`, so your browser must reach the app there.

2. Set `REGISTRATION_ENABLED=true` in `.env` and start the stack with `docker compose -f compose.production.yaml up -d`. Open `APP_URL`, register (enter your email, open the link you are sent, then choose a username and password) and log in. Then check on the Používatelia page that you are the Admin and the only User. If you are not, see [below](#someone-else-registered-first).
3. Set `REGISTRATION_ENABLED=false`, unless visitors should keep registering on their own, and run `docker compose -f compose.production.yaml up -d` again. You can add other Users from the Používatelia page. With Registration left on, everyone who registers waits for your Approval.
4. Only now remove the `allow` and `deny` lines and reload nginx.

#### Someone else registered first

You can tell by the login refusing you because your User waits for Approval, by the Používatelia page missing because you are not an Admin, or by an Active User you do not know on that page. An unknown User who is only waiting for Approval registered after you: reject them, and nothing else is needed.

Otherwise do not keep using that database. Stop the app and start again with an empty one. **This deletes every User, Vehicle and picture**, so do it only on a new installation:

1. Restrict the proxy as in step 1 of [First run](#first-run).
2. Stop the stack and delete its `uploads` volume: `docker compose -f compose.production.yaml down -v`.
3. Drop the database and create it again, connected to the PostgreSQL server as a user who may do that. With the database and its owner both named `carlog`:

    ```sql
    DROP DATABASE carlog;
    CREATE DATABASE carlog OWNER carlog;
    ```

4. Continue from step 2 of [First run](#first-run). `migrate` creates the tables again.

## For developers

Development and CI run on Linux and macOS only. Windows is not supported.

### npm scripts

Run scripts with `npm run <script>` from the repository root.

| Script          | Description                                                                          |
| --------------- | ------------------------------------------------------------------------------------ |
| `dev`           | Generate the Prisma client and start the development server                          |
| `build`         | Generate the Prisma client and build the application                                 |
| `start`         | Start the production build (reads `.env` if present)                                 |
| `typecheck`     | Generate the Prisma client and run the TypeScript compiler                           |
| `lint`          | Check ESLint rules across the repository                                             |
| `lint:fix`      | Fix ESLint issues across the repository                                              |
| `prettier`      | Check formatting across the repository                                               |
| `prettier:fix`  | Format every file in the repository                                                  |
| `test`          | Run the Vitest unit and integration tests once                                       |
| `test:watch`    | Run the Vitest tests in watch mode                                                   |
| `test:e2e`      | Build the app (unless `CI` is set) and run the Playwright tests                      |
| `services:up`   | Start PostgreSQL and MailDev with Docker Compose                                     |
| `services:down` | Stop the Compose services (data is kept)                                             |
| `db:generate`   | Generate the Prisma client into `src/generated/prisma`                               |
| `db:migrate`    | Create and apply a migration with `prisma migrate dev` (interactive terminal only)   |
| `db:migration`  | Create a migration from schema changes without prompts, then apply it in development |
| `db:check`      | Fail, printing the missing SQL, when the migrations do not match the schema          |
| `db:deploy`     | Apply pending migrations (no new migrations are created)                             |
| `prepare`       | Configure Husky hooks                                                                |

### Main technologies

- **Application:** TypeScript, React, TanStack Start/Router, Vite, and Nitro.
- **Data and forms:** TanStack Query, TanStack Form, and Zod.
- **Database:** PostgreSQL 19 and Prisma with the PostgreSQL adapter.
- **Interface:** `@tfilo/tope-ui`, Tailwind CSS, and i18next; Slovak translations, English source and documentation.
- **Charts:** Recharts.
- **Maps:** Leaflet with Leaflet.markercluster and OpenStreetMap tiles. Browsers give the device's position (Geolocation API) only over HTTPS or on `localhost`.
- **Server utilities:** Node.js native Argon2id, Sharp images, and Nodemailer/Handlebars email.
- **Tooling:** Vitest, Playwright, ESLint, Prettier, Docker Compose, and GitHub Actions.

### Environment variables

All configuration is read and validated in one place, `src/config/env.server.ts`. If a variable is missing or invalid, the server refuses to start and lists every problem. The check that `SMTP_USER` and `SMTP_PASSWORD` are set together runs only once every other variable is valid, so it can show up on a later start. For development, copy `.env.example` to `.env`; the dev server and `npm start` read it. In containers, set the variables in the environment.

| Variable               | Required | Description                                                                                                                                                                                                                                                                                                                       | Example                                                             |
| ---------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `DATABASE_URL`         | yes      | PostgreSQL connection URL                                                                                                                                                                                                                                                                                                         | `postgresql://carlog:carlog@localhost:5432/carlog`                  |
| `REGISTRATION_ENABLED` | yes      | `true` or `false`. Whether visitors can register on their own                                                                                                                                                                                                                                                                     | `true`                                                              |
| `APP_URL`              | yes      | Public base URL of the app, used to build links in emails                                                                                                                                                                                                                                                                         | `https://car-log.example.com`                                       |
| `SMTP_HOST`            | yes      | SMTP server host                                                                                                                                                                                                                                                                                                                  | `smtp.example.com`                                                  |
| `SMTP_PORT`            | yes      | SMTP server port, from 1 to 65535                                                                                                                                                                                                                                                                                                 | `587`                                                               |
| `SMTP_USER`            | no       | SMTP user name. Leave empty, together with `SMTP_PASSWORD`, for a server without authentication                                                                                                                                                                                                                                   | `mailer`                                                            |
| `SMTP_PASSWORD`        | no       | SMTP password. Required when `SMTP_USER` is set                                                                                                                                                                                                                                                                                   | `secret`                                                            |
| `SMTP_REQUIRE_TLS`     | no       | `true` or `false`. Defaults to `true`: email is sent only over an encrypted connection, see the note below. `false` allows a server without TLS, such as MailDev or one on a trusted local network                                                                                                                                | `true`                                                              |
| `SMTP_FROM`            | yes      | Sender of all emails. Quote it in `.env` when it contains spaces or `<>`                                                                                                                                                                                                                                                          | `"Denník vozidla <noreply@example.com>"`                            |
| `UPLOAD_DIR`           | yes      | Directory for uploaded vehicle pictures, outside the public folder                                                                                                                                                                                                                                                                | `/data/uploads`                                                     |
| `VEHICLE_PICTURE_SIZE` | no       | Most pixels the longer side of a vehicle picture may have. Defaults to `800`. A change applies to pictures uploaded from then on                                                                                                                                                                                                  | `800`                                                               |
| `BACKUP_MAX_MB`        | no       | Largest backup file the import reads, in MB, from 1 to 500. Defaults to `10`. The reverse proxy must accept a slightly larger body on `/backup-import`                                                                                                                                                                            | `10`                                                                |
| `PASSWORD_PEPPER`      | yes      | Secret, at least 32 characters, mixed into every password hash, and into how [failed logins](#failed-logins) are counted, and never stored in the database. Generate it with `openssl rand -base64 32`. Changing or losing it makes every stored password stop matching, so keep it, and back it up, for the life of the database | `dGhpcyBpcyBub3QgYSByZWFsIHBlcHBlciwgbWFrZSBvbmU=`                  |
| `ARGON2_MEMORY`        | no       | Argon2id memory cost of new password hashes, in KiB. Defaults to `65536` (64 MiB). At least 8 for each lane of `ARGON2_PARALLELISM`                                                                                                                                                                                               | `65536`                                                             |
| `ARGON2_PASSES`        | no       | Argon2id passes of new password hashes. Defaults to `3`                                                                                                                                                                                                                                                                           | `3`                                                                 |
| `ARGON2_PARALLELISM`   | no       | Argon2id lanes of new password hashes. Defaults to `1`                                                                                                                                                                                                                                                                            | `1`                                                                 |
| `SHADOW_DATABASE_URL`  | no       | Empty database that `db:migration` and `db:check` replay migrations into. Not read by the app. Prisma empties it on every run, so never point it at real data                                                                                                                                                                     | `postgresql://carlog:carlog@localhost:5432/carlog_shadow` (default) |

> **Keep `REGISTRATION_ENABLED=true` until the first User has registered.** Whoever registers first becomes the Admin, so in production follow [First run](#first-run). Once that Admin exists, you can turn Registration off and add other Users from the Používatelia page.

> **Email needs an encrypted connection to the mail server.** Port 465 uses TLS from the start; any other port must upgrade with STARTTLS, or the email is not sent. The server's certificate must be valid for `SMTP_HOST`. After upgrading from a version without `SMTP_REQUIRE_TLS`, a mail server without TLS stops receiving email until you set `SMTP_REQUIRE_TLS=false`; do that only on a network you trust, because password links and the SMTP login can then be read on the way.

> **Changed Argon2 parameters reach an existing password at its User's next login.** Every stored hash keeps the parameters it was made with, so existing passwords keep working. When a User logs in, a hash made with other parameters is replaced with one made with the current ones; that one login takes longer, and nothing else changes for the User. Until then a refused login for that User takes as long as the old parameters need, while one for an unknown username or email takes as long as the new ones, so the difference can reveal that the User exists. It stays for Users who do not log in or set a new password after the change.

> **Serve the app over HTTPS.** The session cookie is `Secure`, so browsers send it only over HTTPS (and to `http://localhost` during development). Without HTTPS nobody can stay logged in.

> **Set `TZ` to your time zone**, for example `TZ=Europe/Bratislava`. Dates and times are stored as local wall-clock time (ADR-0001), and the server takes "now" from its own time zone, which is UTC in most containers.

### Cleanup of unusable data

The app's server deletes data that can no longer be used: expired sessions, and email verification links (for Registration and email changes) and password links (for "Zabudnuté heslo" and created Users) 7 days after they expire, used or not. Until then, opening such a link still says it was used or has expired; to keep links longer or shorter, change `EXPIRED_LINK_KEPT_DAYS` in `src/auth/link-token.server.ts`. It also deletes the counts of [failed logins](#failed-logins) that ended.

The cleanup runs once when the server starts and then every hour, from the Nitro plugin `src/nitro/cleanup.server.ts`, so production needs no separate job or manual step. To change how often it runs, change `CLEANUP_INTERVAL_MS` there. Each run deletes only rows that can no longer be used, so runs from several app instances at the same time are safe.

### Development with Compose

`compose.yaml` runs the services the app needs for development and testing:

- **PostgreSQL 19** on `localhost:5432` (user and password `carlog`). On first start it creates four databases: `carlog` for development, `carlog_test` for Vitest, `carlog_e2e` for Playwright and `carlog_shadow`, the empty shadow database Prisma needs to compare the migrations with the schema.
- **MailDev 2.2.1**: SMTP on `localhost:1025`, web UI and REST API on <http://localhost:1080>. Every email the app sends lands here.

First run:

`@tfilo/tope-ui` is installed from GitHub Packages, which needs a token even for public packages. Create a [personal access token (classic)](https://github.com/settings/tokens) with the `read:packages` scope and export it as `NODE_AUTH_TOKEN` before installing; `.npmrc` reads it from the environment. Keep the token out of the repository, for example in your shell profile.

```sh
export NODE_AUTH_TOKEN=<your token>   # needed by npm ci and npm install
npm ci
cp .env.example .env
npm run services:up        # docker compose up -d --wait
npm run db:deploy          # apply migrations to the development database
npm run dev                # http://localhost:3000
```

Tests need the Compose services running:

```sh
npm test                   # Vitest against carlog_test; migrates it first and empties every table before each test
npx playwright install chromium   # once
npm run test:e2e           # builds the app, starts it on port 3100 against carlog_e2e and MailDev, runs Playwright
```

`npm run test:e2e` builds into `.output`, the same folder `npm start` serves, so it replaces any build you made before. Run `npm run build` again before `npm start` if you need your own build. With `CI` set, it skips the build and tests the existing `.output`, so a pipeline runs `npm run build` once, then tests and ships that same build.

Override the test databases with `TEST_DATABASE_URL` and `E2E_DATABASE_URL`, and MailDev with `MAILDEV_URL`. In Playwright tests, read emails with the helpers in `e2e/maildev.ts`, and import `test` from `e2e/test.ts`, not from Playwright: it fails a test whose page violates the Content Security Policy.

The databases are created only when the `postgres-data` volume is new. To start from scratch, run `docker compose down -v`. You don't need to for `carlog_shadow`: on an older volume, `db:migration`, `db:check` and `db:migrate` create it the first time they run.

After changing `prisma/schema.prisma`, run `npm run db:migration -- <change>` to create a migration, where `<change>` is snake_case (for example `vehicle_picture`). It asks nothing, so agents can run it too. It writes Prisma's SQL to `prisma/migrations/<timestamp>_<change>/migration.sql`, refuses when the schema has nothing to migrate, and then applies the migration to the development database with `prisma migrate deploy` (with no `DATABASE_URL` it prints `npm run db:deploy` as the next step instead). Edit the SQL before committing when the change needs data moved, then check with `npm run db:check` that the migrations still build the schema. `npm run db:migrate -- --name <change>` (`prisma migrate dev`) still works, but only in an interactive terminal. Every primary key uses `@default(dbgenerated("uuidv7()")) @db.Uuid`. Every date and time, system timestamps included, is `DateTime @db.Timestamp(0)` with no default, holding wall-clock time (ADR-0001); convert values with `toDbDateTime`/`fromDbDateTime` from `src/date-time.server.ts`.

### CI/CD Pipeline

GitHub Actions runs `.github/workflows/ci.yml` on every pull request and on every push to `main`. A newer push to the same branch or pull request cancels the run it replaces. The workflow needs no repository secrets.

Every action in `.github/workflows` is pinned to a full commit SHA, with its version in a comment, because a tag can be moved to other code. Pin a new action the same way, with the SHA from the action's own repository. Dependabot (`.github/dependabot.yml`) checks weekly for new versions and opens pull requests that update both the SHA and the comment.

One job on Ubuntu with Node.js 26 runs these steps in order. Each check is its own step, so a red run names the check that failed:

1. **Install:** `npm ci` from the lockfile, with the npm cache restored. The workflow's `GITHUB_TOKEN` (with `packages: read`) authenticates to GitHub Packages; the package grants this repository read access.
2. **Lint:** `npm run lint` over the whole repository; any error or warning fails.
3. **Format check:** `npm run prettier` over the whole repository.
4. **Typecheck:** `npm run typecheck`.
5. **Start services:** `npm run services:up` starts PostgreSQL and MailDev from `compose.yaml`, the same services used locally.
6. **Migrations check:** `npm run db:check` replays `prisma/migrations` into `carlog_shadow` and fails when the result differs from `prisma/schema.prisma`, printing the SQL that is missing. It compares structure only, not data migrations.
7. **Unit tests:** `npm test` (Vitest against `carlog_test`).
8. **Build:** `npm run build` with no `DATABASE_URL` and no `.env`, so a build that needs a database fails.
9. **E2E:** `npm run test:e2e` (Playwright against `carlog_e2e` and MailDev). With `CI` set it serves the `.output` from the build step, so the tested build is the shipped build.

When the e2e step fails, the Playwright report and test results (traces included) are uploaded as the `playwright-report` artifact.

The pre-commit hook runs ESLint and Prettier on staged files only. The typecheck, the tests and the build run in CI. Images are published by a separate workflow when a release is published; see [Images](#images).

### Naming conventions

| Item                      | Convention                           | Short example                     |
| ------------------------- | ------------------------------------ | --------------------------------- |
| Files                     | Lowercase kebab-case                 | `vehicle-form.tsx`                |
| Server-only modules       | `.server.ts` suffix                  | `vehicle.server.ts`               |
| Type-only modules         | `.types.ts` suffix                   | `vehicle.types.ts`                |
| Validation schemas        | `*.schema.ts`                        | `vehicle.schema.ts`               |
| Query options             | `*.queries.ts`                       | `vehicle.queries.ts`              |
| Error codes/helpers       | `*.errors.ts`                        | `vehicle.errors.ts`               |
| Unit/integration tests    | `*.test.ts`                          | `vehicles.test.ts`                |
| Browser tests             | `*.spec.ts`                          | `vehicles.spec.ts`                |
| React components/types    | PascalCase                           | `VehicleForm`, `SessionUser`      |
| Functions/variables       | camelCase                            | `createOwnedVehicle`, `vehicleId` |
| Finite application values | PascalCase object; uppercase members | `ResultKind.CREATED`              |
| Database models           | Singular PascalCase                  | `Vehicle`, `FuelRecord`           |
| Environment variables     | UPPER_SNAKE_CASE                     | `APP_URL`                         |
| Migrations                | Timestamp plus snake_case            | `20261114210000_data_transfer`    |

Route files follow TanStack Router conventions, for example `_authenticated` for a layout and `$vehicleId` for a parameter. Source identifiers and documentation are English; Slovak user-facing text belongs in `src/i18n/locales/sk/`. Use the generated Prisma enums for roles, statuses, and fuel types.
