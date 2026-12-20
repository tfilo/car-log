# Backup format, version 1

A Backup is one JSON file with a User's Vehicles, with their pictures, Categories, Refuelings and Expenses. A User downloads one with the Export and reads one with the Import, both on the Profile page. The Export (`src/export/export.server.ts`) writes it, and `src/import/import.schema.ts` checks a file against this document.

## What the Export writes

- All of the User's Vehicles, by manufacturer and model; each Vehicle's Fuels in the order of the fixed list, its Categories by name, and its Refuelings and Expenses oldest first.
- Everything the User entered, so that importing the file into an account with no Vehicles restores them in full. Database ids and system timestamps (when a record was created or last changed) are not part of it: restored records get new ones.
- Each picture as its stored WebP file.

## What the Import does

- Every Vehicle in the file becomes a **new** Vehicle of the User. The Import never merges into, or changes, an existing Vehicle, even one with the same licence plate or VIN. Importing the same file twice adds its Vehicles twice.
- A picture is stored as an uploaded one is: it must be a JPEG, PNG, WebP or HEIC picture of up to 10 MB and 64 megapixels, and it is scaled down to the server's `VEHICLE_PICTURE_SIZE` and saved as WebP.
- The file may be up to `BACKUP_MAX_MB` MB, 10 MB unless the server sets otherwise.
- It is all or nothing: the whole file is checked against every rule below, and written in one transaction. If anything is wrong, nothing is kept, and the User sees a list of every problem with the Vehicle, Refueling or Expense it is in (counted from 1, in the order of the file) and the field.

## The file

```json
{
    "format": "car-log-backup",
    "version": 1,
    "vehicles": [
        {
            "manufacturer": "Škoda",
            "model": "Octavia",
            "firstRegistration": "2019-03-05",
            "licensePlate": "BA123XY",
            "vin": null,
            "colour": "Modrá",
            "picture": "UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoBAAEAAUAmJaACdLoB+AADsAD+7nZ//q0PlofLQ/c+/+QWlct3YAAA",
            "fuels": ["PETROL", "LPG"],
            "categories": [
                { "name": "Olej", "serviceIntervalKm": 15000, "serviceIntervalMonths": 12 },
                { "name": "STK", "serviceIntervalKm": null, "serviceIntervalMonths": 24 }
            ],
            "refuelings": [
                {
                    "fuel": "PETROL",
                    "amount": "40.50",
                    "totalCost": "65.20",
                    "odometer": 50120,
                    "dateTime": "2026-03-01T14:05:00",
                    "fullTank": true,
                    "missed": false,
                    "location": { "latitude": 48.148598, "longitude": 17.107748 }
                }
            ],
            "expenses": [
                {
                    "category": "STK",
                    "price": "45.50",
                    "odometer": 50200,
                    "dateTime": "2026-03-02T09:00:00",
                    "description": "Emisná kontrola"
                }
            ]
        }
    ]
}
```

Every field is required. A field that may be empty takes `null`; it may not be left out. Fields that are not listed here are refused, so a misspelt field is never ignored silently.

### Top level

| Field      | Value                                        |
| ---------- | -------------------------------------------- |
| `format`   | Always `"car-log-backup"`.                   |
| `version`  | Always `1`. A new version gets a new number. |
| `vehicles` | A list of at least one Vehicle.              |

### Vehicle

| Field               | Value                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| `manufacturer`      | Text, 1–64 characters after trimming surrounding spaces.                                            |
| `model`             | Text, 1–64 characters after trimming.                                                               |
| `firstRegistration` | A real date `YYYY-MM-DD` from 1900 to 2100, or `null`.                                              |
| `licensePlate`      | Text up to 20 characters, or `null`. An empty text is stored as `null`.                             |
| `vin`               | Text up to 32 characters, or `null`.                                                                |
| `colour`            | Text up to 32 characters, or `null`.                                                                |
| `picture`           | The picture's file as base64, without a `data:` prefix, or `null` for none.                         |
| `fuels`             | A list of one or more different Fuels: `PETROL`, `DIESEL`, `LPG`, `CNG`, `ELECTRICITY`, `HYDROGEN`. |
| `categories`        | A list of Categories, possibly empty, in any order. It holds Categories with no Expenses too.       |
| `refuelings`        | A list of Refuelings, possibly empty, in any order.                                                 |
| `expenses`          | A list of Expenses, possibly empty, in any order.                                                   |

### Category

| Field                   | Value                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| `name`                  | Text, 1–64 characters after trimming.                                                          |
| `serviceIntervalKm`     | The distance part of its Service interval: an integer, whole km, from 1 to 300 000, or `null`. |
| `serviceIntervalMonths` | The time part of its Service interval: an integer, whole months, from 1 to 240, or `null`.     |

### Refueling

| Field       | Value                                                                                                                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fuel`      | One of the Vehicle's `fuels`.                                                                                                                                                                                               |
| `amount`    | A decimal string, more than 0 and up to `99999.999`, with up to 3 decimals.                                                                                                                                                 |
| `totalCost` | A decimal string, EUR, from `0` up to `99999999.99`, with up to 2 decimals.                                                                                                                                                 |
| `odometer`  | An integer, whole km, from 0 to 9 999 999.                                                                                                                                                                                  |
| `dateTime`  | A real wall-clock date and time `YYYY-MM-DDTHH:mm:ss`.                                                                                                                                                                      |
| `fullTank`  | `true` when the tank was filled up, or the battery charged to its usual target level.                                                                                                                                       |
| `missed`    | `true` when at least one earlier Refueling was not recorded.                                                                                                                                                                |
| `location`  | Where the Refueling happened, `{ "latitude": 48.148598, "longitude": 17.107748 }` in degrees (WGS 84) as JSON numbers: `latitude` from -90 to 90, `longitude` from -180 to 180, stored with 6 decimals, or `null` for none. |

### Expense

| Field         | Value                                                                       |
| ------------- | --------------------------------------------------------------------------- |
| `category`    | Text, 1–64 characters after trimming: the `name` of its Category.           |
| `price`       | A decimal string, EUR, from `0` up to `99999999.99`, with up to 2 decimals. |
| `odometer`    | An integer, whole km, from 0 to 9 999 999, or `null`.                       |
| `dateTime`    | A real wall-clock date and time `YYYY-MM-DDTHH:mm:ss`.                      |
| `description` | Text up to 500 characters, or `null`. An empty text is stored as `null`.    |

No text may contain the NUL character (`\u0000`).

### Rules across records

Each Vehicle's records are checked together, as the app checks them when a User adds them by hand:

- No two of the Vehicle's `categories` have the same `name`, whatever its letter case.
- An Expense's `category` must be the `name` of one of the Vehicle's `categories`, in any letter case.
- An Expense in a Category with a `serviceIntervalKm` must have an `odometer`.
- A Refueling's `fuel` must be one of the Vehicle's `fuels`.
- A Vehicle has at most one Refueling per `fuel` and `dateTime`.
- **Odometer history:** across the Vehicle's Refuelings and those of its Expenses that have an `odometer`, ordered by `dateTime`, a later record never has a lower reading, and records at the same `dateTime` have the same reading.

The rules above are checked only once the file has the right shape: a file with a wrong field shows those problems first.
