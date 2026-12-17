import type { SessionUser } from '../auth/auth.types';
import { isCategoriesError } from '../categories/categories.errors';
import { categoriesWithOdometer, type CategoriesWithOdometer } from '../categories/categories.server';
import { ServiceStatus, type ServiceRemaining } from '../categories/service-status';
import { db } from '../db.server';
import { costPer100Km } from '../refuelings/consumption';
import { refuelingsForCalculation } from '../refuelings/refuelings.server';
import { presetRange, RangePreset } from '../statistics/statistics-range';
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

/** One Vehicle's Categories needing attention, by name, and its summary; null when the Vehicle has been deleted meanwhile. */
async function summarize(
    actor: SessionUser,
    vehicle: VehicleListItem,
    now: string
): Promise<{ attention: AttentionItem[]; summary: VehicleSummary } | null> {
    // The Refuelings are read before the Categories: a deleted Vehicle just has none, and only the Categories refuse it.
    const refuelings = await refuelingsForCalculation(db, actor, vehicle.id);
    let measured: CategoriesWithOdometer;
    try {
        measured = await categoriesWithOdometer(actor, vehicle.id, now);
    } catch (error) {
        if (isCategoriesError(error)) {
            return null;
        }
        throw error;
    }
    const attention = measured.categories.flatMap(({ id, name, serviceStatus, serviceRemaining }) =>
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
            latestOdometer: measured.odometer,
            costPer100Km: costPer100Km(refuelings, presetRange(RangePreset.LAST_12_MONTHS, now)),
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
