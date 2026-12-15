/**
 * Alphabetical order by the Slovak collation, ignoring letter case but not accents, so Š is its own letter after S:
 * Seat, Subaru, Škoda. A fixed locale keeps the order the same on any server.
 */
export const byName = new Intl.Collator('sk', { sensitivity: 'accent' });
