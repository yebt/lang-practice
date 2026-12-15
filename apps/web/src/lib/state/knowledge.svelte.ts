import { liveQuery, type Subscription } from 'dexie';
import { emptyChanges, TABLES, type Changes, type TableName } from '@lp/contracts';
import type { Knowledge } from '@lp/engine';
import { db, dexieStore } from '../storage/database';
import { writeLocal } from '../storage/row-store';

/** Filtered here: a Dexie filter walks a cursor row by row, which takes seconds on long histories. */
const readLive = async (table: TableName) =>
    (await db.rows(table).toArray()).filter((row) => row.deletedAt === null);

/** Mirror of IndexedDB in memory. Dexie also reports writes made by other tabs and by sync. */
class KnowledgeState {
    current = $state.raw<Knowledge>(emptyChanges());
    isReady = $state(false);
    isBroken = $state(false);
    pendingCount = $state(0);
    private subscriptions: Subscription[] = [];
    private onWrite = () => {};

    start(onWrite: () => void) {
        this.onWrite = onWrite;
        const loaded = new Set<string>();
        const fail = (error: unknown) => {
            console.error(error);
            this.isBroken = true;
        };
        this.subscriptions = TABLES.map((table) =>
            liveQuery(() => readLive(table)).subscribe({
                next: (rows) => {
                    this.current = { ...this.current, [table]: rows };
                    loaded.add(table);
                    if (loaded.size === TABLES.length) this.isReady = true;
                },
                error: fail,
            }),
        );
        this.subscriptions.push(
            liveQuery(() => db.dirty.count()).subscribe({
                next: (count) => (this.pendingCount = count),
                error: fail,
            }),
        );
    }

    stop() {
        for (const subscription of this.subscriptions) subscription.unsubscribe();
    }

    /** Saves the learner's edits; the network is never waited for. */
    async save(changes: Partial<Changes>): Promise<void> {
        await writeLocal(dexieStore, $state.snapshot(changes) as Partial<Changes>, Date.now());
        void requestPersistence();
        this.onWrite();
    }
}

export const knowledge = new KnowledgeState();

/** Straight from disk, for flows that must see a write made a moment ago. */
export async function loadKnowledge(): Promise<Knowledge> {
    const rows = await Promise.all(TABLES.map(readLive));
    return Object.fromEntries(TABLES.map((table, i) => [table, rows[i]])) as unknown as Knowledge;
}

let hasAskedPersistence = false;
/** Asked once there is something to lose; otherwise the browser may evict the data. */
async function requestPersistence() {
    if (hasAskedPersistence) return;
    hasAskedPersistence = true;
    try {
        await navigator.storage?.persist?.();
    } catch {
        // Best effort: without it the data still works, only with weaker guarantees.
    }
}
