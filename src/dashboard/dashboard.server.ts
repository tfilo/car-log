import type { SessionUser } from '../auth/auth.types';
import { addDays, addMonths } from '../calendar-date';
import { isCategoriesError } from '../categories/categories.errors';
import { listCategories, type CategoryListItem } from '../categories/categories.server';
import { ServiceStatus, type ServiceRemaining } from '../categories/service-status';
import { db } from '../db.server';
import { currentOdometer } from '../odometer/odometer-history.server';
import type { DateRange } from '../refuelings/consumption';
import { isRefuelingsError } from '../refuelings/refuelings.errors';
import { vehicleFigures } from '../refuelings/refuelings.server';
import type { PictureId } from '../vehicles/vehicles.schema';
import { listVehicles, type VehicleListItem } from '../vehicles/vehicles.server';

// Nástenka: what the User should look at first, across all of their own Vehicles. Nobody else, an Admin included, sees
// them. Everything here is calculated whenever the page is shown, never stored.

/** A Category that needs attention: its Service status is anything but OK. */
export type AttentionItem = {
    vehicleId: string;
    categoryId: string;
    categoryName: string;
    status: Exclude<ServiceStatus, typeof ServiceStatus.OK>;
    /** The km and days left until its Service interval runs out, negative once it has. */
    remaining: ServiceRemaining;
};

/** One Vehicle's summary on Nástenka. */
export type VehicleSummary = {
    id: string;
    manufacturer: string;
    model: string;
    pictureId: PictureId | null;
    /** The Vehicle's highest Odometer reading of any kind, or null when it has none. */
    latestOdometer: number | null;
    /** In EUR with 2 decimals, over the last 12 months; null when no km were driven in them. */
    costPer100Km: string | null;
    /** How many of its Categories need attention. */
    attentionCount: number;
};

/** What Nástenka shows. */
export type Dashboard = {
    /** Every Category needing attention, Overdue first, then Due soon, then Never recorded. */
    attention: AttentionItem[];
    /** The User's Vehicles, in the order of the Vozidlá page. */
    vehicles: VehicleSummary[];
};

/** The order of the attention panel: the most urgent first. */
const urgency: Record<AttentionItem['status'], number> = {
    [ServiceStatus.OVERDUE]: 0,
    [ServiceStatus.DUE_SOON]: 1,
    [ServiceStatus.NEVER_RECORDED]: 2
};

/** The last 12 months up to the day of the wall-clock `now`: 13.12.2025 to 12.12.2026 on 12.12.2026, both days included. */
export function last12Months(now: string): DateRange {
    return { from: addDays(addMonths(now, -12), 1).slice(0, 10), to: now.slice(0, 10) };
}

/** One Vehicle's Categories needing attention, by name, and its summary; null when the Vehicle has been deleted meanwhile. */
async function summarize(
    actor: SessionUser,
    vehicle: VehicleListItem,
    now: string
): Promise<{ attention: AttentionItem[]; summary: VehicleSummary } | null> {
    let categories: CategoryListItem[];
    let costPer100Km: string | null;
    try {
        categories = await listCategories(actor, vehicle.id, now);
        ({ costPer100Km } = await vehicleFigures(actor, vehicle.id, last12Months(now)));
    } catch (error) {
        if (isCategoriesError(error) || isRefuelingsError(error)) {
            return null;
        }
        throw error;
    }
    const attention = categories.flatMap(({ id, name, serviceStatus, serviceRemaining }) =>
        serviceStatus === null || serviceStatus === ServiceStatus.OK
            ? []
            : [{ vehicleId: vehicle.id, categoryId: id, categoryName: name, status: serviceStatus, remaining: serviceRemaining }]
    );
    return {
        attention,
        summary: {
            id: vehicle.id,
            manufacturer: vehicle.manufacturer,
            model: vehicle.model,
            pictureId: vehicle.pictureId,
            latestOdometer: await currentOdometer(db, vehicle.id),
            costPer100Km,
            attentionCount: attention.length
        }
    };
}

/** Nástenka of the User at the wall-clock `now`. */
export async function dashboard(actor: SessionUser, now: string): Promise<Dashboard> {
    const summaries = [];
    for (const vehicle of await listVehicles(actor)) {
        const summary = await summarize(actor, vehicle, now);
        if (summary) {
            summaries.push(summary);
        }
    }
    return {
        // A stable sort keeps the Vehicles in their listed order, and each Vehicle's Categories by name.
        attention: summaries.flatMap(({ attention }) => attention).sort((a, b) => urgency[a.status] - urgency[b.status]),
        vehicles: summaries.map(({ summary }) => summary)
    };
}
