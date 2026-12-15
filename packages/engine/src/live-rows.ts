import type { Entry, Sense } from '@lp/contracts';

export const live = <T extends { deletedAt: number | null }>(rows: T[]): T[] =>
    rows.filter((row) => row.deletedAt === null);

export interface SenseWithEntry {
    sense: Sense;
    entry: Entry;
}

/** A sense whose entry was deleted is gone too, even if its own tombstone never arrived. */
export function liveSenses(k: { entries: Entry[]; senses: Sense[] }): SenseWithEntry[] {
    const entries = new Map(live(k.entries).map((entry) => [entry.id, entry]));
    return live(k.senses).flatMap((sense) => {
        const entry = entries.get(sense.entryId);
        return entry ? [{ sense, entry }] : [];
    });
}
