# Backup format, version 1

A Backup is one JSON file with a User's Vehicles, Refuelings and Expenses. A User imports a Backup on the Profile page (`src/import/import.schema.ts` checks a file against this document). This document is the contract for whatever writes one:

- the exporter in the old Refueling Log app ([`petrafilova/refueling-log`](https://github.com/petrafilova/refueling-log)), described in [Exporting from Refueling Log](#exporting-from-refueling-log);
- later, this app's own export, so Users can back up their data.

## What the Import does

- Every Vehicle in the file becomes a **new** Vehicle of the User. The Import never merges into, or changes, an existing Vehicle, even one with the same licence plate or VIN.
- The expense types that a Vehicle's Expenses use become that Vehicle's Categories, with no Service interval. A Vehicle gets only the Categories its own Expenses use. Expense type names that differ only in letter case (`STK`, `stk`) become one Category, named as the first of them in the file.
- Pictures are not part of the format.
- It is all or nothing: the whole file is checked against every rule below and written in one transaction. If anything is wrong, nothing is written, and the User sees a list of every problem with the Vehicle, Refueling or Expense it is in (counted from 1, in the order of the file) and the field.

## Exporting from Refueling Log

The exporter in the old app turns its data into this format. Apart from renaming fields, it must:

1. **Convert timestamps to wall-clock time.** The old app stores `timestamp with time zone`. Convert each `dateTime` to the `Europe/Bratislava` time zone and write it as `YYYY-MM-DDTHH:mm:ss`, with no offset, no `Z` and no fractions of a second. For example `2026-03-01T13:05:00Z` becomes `2026-03-01T14:05:00`.
2. **Round Odometer readings to whole km.** The old app's `mileage` is `numeric(10,2)`; write it as a JSON integer, rounded half up: `50120.50` becomes `50121`.
3. **Map `GASOLINE` to `PETROL`.** The other Fuels keep their names.
4. Write decimals (`quantity`, `totalPrice`, `price`) as JSON **strings** with a dot, as the old app's database returns them (`"40.50"`), never as JSON numbers.
5. Export one user's Vehicles: the file is imported by that User into their own account.

Old field → new field:

| Old app                                | Format                                                     |
| -------------------------------------- | ---------------------------------------------------------- |
| `Vehicles.brand`                       | `manufacturer`                                             |
| `Vehicles.model`                       | `model`                                                    |
| `Vehicles.dateOfReg`                   | `firstRegistration`                                        |
| `Vehicles.licensePlateNo`              | `licensePlate`                                             |
| `Vehicles.vin`                         | `vin`                                                      |
| `Vehicles.color`                       | `colour`                                                   |
| `VehicleFuels.fuel`                    | `fuels[]`                                                  |
| `FuelLogs` (through `VehicleFuels`)    | `refuelings[]`, with `VehicleFuels.fuel` as `fuel`         |
| `FuelLogs.quantity`                    | `amount`                                                   |
| `FuelLogs.totalPrice`                  | `totalCost` (`unitPrice` and `consumption` are not needed) |
| `FuelLogs.mileage`                     | `odometer`                                                 |
| `FuelLogs.dateTime`                    | `dateTime`                                                 |
| `FuelLogs.full`                        | `fullTank`                                                 |
| `FuelLogs.previousMissing`             | `missed`                                                   |
| `ExpenseLogs`                          | `expenses[]`                                               |
| `ExpenseTypes.name` (through `typeId`) | `expenseType`                                              |
| `ExpenseLogs.price`                    | `price`                                                    |
| `ExpenseLogs.mileage`                  | `odometer`                                                 |
| `ExpenseLogs.dateTime`                 | `dateTime`                                                 |
| `ExpenseLogs.comment`                  | `description`                                              |

`MonthStatistics` is not exported: this app calculates its statistics from the records.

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
            "fuels": ["PETROL", "LPG"],
            "refuelings": [
                {
                    "fuel": "PETROL",
                    "amount": "40.50",
                    "totalCost": "65.20",
                    "odometer": 50120,
                    "dateTime": "2026-03-01T14:05:00",
                    "fullTank": true,
                    "missed": false
                }
            ],
            "expenses": [
                {
                    "expenseType": "STK",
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
| `fuels`             | A list of one or more different Fuels: `PETROL`, `DIESEL`, `LPG`, `CNG`, `ELECTRICITY`, `HYDROGEN`. |
| `refuelings`        | A list of Refuelings, possibly empty, in any order.                                                 |
| `expenses`          | A list of Expenses, possibly empty, in any order.                                                   |

### Refueling

| Field       | Value                                                                                                                                                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fuel`      | One of the Vehicle's `fuels`.                                                                                                                                                                                                                           |
| `amount`    | A decimal string, more than 0 and up to `99999.999`, with up to 3 decimals.                                                                                                                                                                             |
| `totalCost` | A decimal string, EUR, from `0` up to `99999999.99`, with up to 2 decimals.                                                                                                                                                                             |
| `odometer`  | An integer, whole km, from 0 to 9 999 999.                                                                                                                                                                                                              |
| `dateTime`  | A real wall-clock date and time `YYYY-MM-DDTHH:mm:ss`.                                                                                                                                                                                                  |
| `fullTank`  | `true` when the tank was filled up, or the battery charged to its usual target level.                                                                                                                                                                   |
| `missed`    | `true` when at least one earlier Refueling was not recorded.                                                                                                                                                                                            |
| `location`  | Optional. Where the Refueling happened, `{ "latitude": 48.148598, "longitude": 17.107748 }` in degrees (WGS 84) as JSON numbers: `latitude` from -90 to 90, `longitude` from -180 to 180, stored with 6 decimals. `null` or a missing field means none. |

### Expense

| Field         | Value                                                                       |
| ------------- | --------------------------------------------------------------------------- |
| `expenseType` | Text, 1–64 characters after trimming: the name of its Category.             |
| `price`       | A decimal string, EUR, from `0` up to `99999999.99`, with up to 2 decimals. |
| `odometer`    | An integer, whole km, from 0 to 9 999 999, or `null`.                       |
| `dateTime`    | A real wall-clock date and time `YYYY-MM-DDTHH:mm:ss`.                      |
| `description` | Text up to 500 characters, or `null`. An empty text is stored as `null`.    |

No text may contain the NUL character (`\u0000`).

### Rules across records

Each Vehicle's records are checked together, as the app checks them when a User adds them by hand:

- A Refueling's `fuel` must be one of the Vehicle's `fuels`.
- A Vehicle has at most one Refueling per `fuel` and `dateTime`.
- **Odometer history:** across the Vehicle's Refuelings and those of its Expenses that have an `odometer`, ordered by `dateTime`, a later record never has a lower reading, and records at the same `dateTime` have the same reading.

The rules above are checked only once the file has the right shape: a file with a wrong field shows those problems first.
