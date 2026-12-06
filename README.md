# car-log-2 (Denník vozidla)

Car-log-2 is a personal and family vehicle expense tracker with a Slovak user interface. It records refueling, EV charging, maintenance, and other vehicle costs, with statistics and service reminders. The application is developed with AI assistance.

## For developers

### npm scripts

Run scripts with `npm run <script>` from the repository root.

| Script         | Description              |
| -------------- | ------------------------ |
| `dev`          | start development server |
| `build`        | build application        |
| `start`        | Start production build   |
| `lint`         | Check ESLint rules       |
| `lint:fix`     | Fix ESLint issues        |
| `prettier`     | Check source formatting  |
| `prettier:fix` | Format source files      |
| `prepare`      | Configure Husky hooks    |

### Main technologies

- **Application:** TypeScript, React, TanStack Start/Router, Vite, and Nitro.
- **Data and forms:** TanStack Query, TanStack Form, and Zod.
- **Database:** PostgreSQL 19 and Prisma with the PostgreSQL adapter.
- **Interface:** `@tfilo/tope-ui`, Tailwind CSS, and i18next; Slovak translations, English source and documentation.
- **Charts and maps:** Recharts, Leaflet, Leaflet.markercluster, and OpenStreetMap tiles.
- **Server utilities:** Node.js native Argon2id, Sharp images, Nodemailer/Handlebars email, and CSV/ZIP libraries.
- **Tooling:** Vitest, Playwright, ESLint, Prettier, Docker Compose, and GitHub Actions.

### Environment variables

TODO

### Development with Compose

TODO

### CI/CD Pipeline

TODO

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
