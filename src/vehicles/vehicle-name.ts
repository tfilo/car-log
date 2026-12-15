/** How pages name a Vehicle: its manufacturer and model, such as `Škoda Octavia`. */
export function vehicleName(vehicle: Readonly<{ manufacturer: string; model: string }>): string {
    return `${vehicle.manufacturer} ${vehicle.model}`;
}
