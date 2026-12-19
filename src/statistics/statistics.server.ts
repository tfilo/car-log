import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { fromDbDateTime } from '../date-time.server';
import type { Fuel } from '../generated/prisma/enums';
import { inDateRange, type DateRange } from '../refuelings/consumption';
import type { Location } from '../refuelings/refuelings.schema';
import { refuelingsForCalculation, storedLocation } from '../refuelings/refuelings.server';
import { FUELS } from '../vehicles/fuel';
import { findOwnVehicleOrThrow, ofOwnVehicle } from '../vehicles/vehicle-ownership.server';
import { VehiclesError, VehiclesErrorCode } from '../vehicles/vehicles.errors';
import type { StatisticsRange } from './statistics.schema';
import { calculateStatistics, type Statistics } from './statistics';
import { presetRange } from './statistics-range';

// Štatistiky of one of the acting User's own Vehicles. Nobody else, an Admin included, sees them.

function vehicleNotFound(): VehiclesError {
    return new VehiclesError(VehiclesErrorCode.VEHICLE_NOT_FOUND);
}

/** A Refueling with a Location, as a pin on the Štatistiky map. Amounts are decimal strings with a dot. */
export type RefuelingPin = {
    id: string;
    fuel: Fuel;
    /** In the Fuel's unit, with 3 decimals. */
    amount: string;
    /** In EUR, with 2 decimals. */
    totalCost: string;
    /** Wall-clock `YYYY-MM-DDTHH:mm:ss` (ADR-0001). */
    dateTime: string;
    location: Location;
};

/** What Štatistiky shows for a Vehicle, and the calendar dates it covers. */
export type VehicleStatistics = Statistics &
    DateRange & {
        /** The Vehicle's Fuels, in the order of the fixed list. */
        fuels: Fuel[];
        /** Whether Consumption is only an estimate, as on a Vehicle with more than one Fuel. */
        estimate: boolean;
        /** The Refuelings in the range that have a Location, oldest first. */
        pins: RefuelingPin[];
    };

/** The statistics of one of the User's Vehicles over a range; a preset range ends on the day of the wall-clock `now`. */
export async function vehicleStatistics(
    actor: SessionUser,
    vehicleId: string,
    range: StatisticsRange,
    now: string
): Promise<VehicleStatistics> {
    const dates = typeof range === 'string' ? presetRange(range, now) : range;
    const { vehicle, refuelings, expenses, located } = await db.$transaction(async (tx) => ({
        vehicle: await findOwnVehicleOrThrow(tx, actor, vehicleId, { fuels: { select: { fuel: true } } }, vehicleNotFound),
        refuelings: await refuelingsForCalculation(tx, actor, vehicleId),
        expenses: await tx.expense.findMany({
            where: { vehicleId, ...ofOwnVehicle(actor) },
            select: { categoryId: true, category: { select: { name: true } }, price: true, dateTime: true }
        }),
        located: await tx.refueling.findMany({
            where: { vehicleId, ...ofOwnVehicle(actor), latitude: { not: null }, longitude: { not: null } },
            orderBy: [{ dateTime: 'asc' }, { id: 'asc' }],
            select: { id: true, fuel: true, amount: true, totalCost: true, dateTime: true, latitude: true, longitude: true }
        })
    }));
    const inRange = inDateRange(dates);
    const pins = located.flatMap(({ latitude, longitude, ...row }): RefuelingPin[] => {
        const location = storedLocation(latitude, longitude);
        const dateTime = fromDbDateTime(row.dateTime);
        return location !== null && inRange(dateTime)
            ? [{ ...row, amount: row.amount.toFixed(3), totalCost: row.totalCost.toFixed(2), dateTime, location }]
            : [];
    });
    const statistics = calculateStatistics(
        refuelings,
        expenses.map((row) => ({
            categoryId: row.categoryId,
            categoryName: row.category.name,
            price: row.price.toFixed(2),
            dateTime: fromDbDateTime(row.dateTime)
        })),
        dates
    );
    const fuels = vehicle.fuels.map(({ fuel }) => fuel);
    return {
        ...statistics,
        fuels: FUELS.filter((fuel) => fuels.includes(fuel)),
        estimate: fuels.length > 1,
        pins,
        ...dates
    };
}
