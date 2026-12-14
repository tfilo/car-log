/**
 * Alphabetical order ignoring letter case and accents, so S and Š count as the same letter: Seat, Škoda, Subaru.
 * Not the Slovak collation, which sorts Š as its own letter after S. A fixed locale keeps the order the same on any server.
 */
export const byName = new Intl.Collator('en', { sensitivity: 'base' });
