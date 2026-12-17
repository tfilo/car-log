import type { SessionUser } from '../auth/auth.types';
import { db } from '../db.server';
import { fromDbDateTime } from '../date-time.server';
import type { Fuel } from '../generated/prisma/enums';
import type { DateRange } from '../refuelings/consumption';
import { FUELS } from '../vehicles/fuel';
import { ofOwnVehicle, ownVehicleWhere } from '../vehicles/vehicle-ownership.server';
import { VehiclesError, VehiclesErrorCode } from '../vehicles/vehicles.errors';
import type { StatisticsRange } from './statistics.schema';
import { calculateStatistics, type Statistics } from './statistics';
import { presetRange } from './statistics-range';

// Štatistiky of one of the acting User's own Vehicles. Nobody else, an Admin included, sees them.

/** What Štatistiky shows for a Vehicle, and the calendar dates it covers. */
export type VehicleStatistics = Statistics &
    DateRange & {
        /** The Vehicle's Fuels, in the order of the fixed list. */
        fuels: Fuel[];
        /** Whether Consumption is only an estimate, as on a Vehicle with more than one Fuel. */
        estimate: boolean;
    };

/** The statistics of one of the User's Vehicles over a range; a preset range ends on the day of the wall-clock `now`. */
export async function vehicleStatistics(
    actor: SessionUser,
    vehicleId: string,
    range: StatisticsRange,
    now: string
): Promise<VehicleStatistics> {
    const dates = typeof range === 'string' ? presetRange(range, now) : range;
    const [vehicle, refuelings, expenses] = await db.$transaction([
        db.vehicle.findFirst({ where: ownVehicleWhere(actor, vehicleId), select: { fuels: { select: { fuel: true } } } }),
        db.refueling.findMany({
            where: { vehicleId, ...ofOwnVehicle(actor) },
            select: { id: true, fuel: true, amount: true, totalCost: true, odometer: true, dateTime: true, fullTank: true, missed: true }
        }),
        db.expense.findMany({
            where: { vehicleId, ...ofOwnVehicle(actor) },
            select: { categoryId: true, category: { select: { name: true } }, price: true, dateTime: true }
        })
    ]);
    if (!vehicle) {
        throw new VehiclesError(VehiclesErrorCode.VEHICLE_NOT_FOUND);
    }
    const statistics = calculateStatistics(
        refuelings.map((row) => ({
            ...row,
            amount: row.amount.toFixed(3),
            totalCost: row.totalCost.toFixed(2),
            dateTime: fromDbDateTime(row.dateTime)
        })),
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
        ...dates
    };
}
