import { TABLES, type TableName } from '@lp/contracts';
import type { RowStore, RowTransaction, SyncMeta, SyncRow } from '../src/lib/storage/row-store';

/** In-memory `RowStore`; transactions run one after another, like IndexedDB write transactions. */
export class MemoryStore implements RowStore {
    readonly rows = new Map(TABLES.map((table) => [table, new Map<string, SyncRow>()]));
    readonly dirty = new Map(TABLES.map((table) => [table, new Set<string>()]));
    meta: SyncMeta = { serverId: null, cursor: 0 };
    private queue: Promise<unknown> = Promise.resolve();

    transaction<T>(work: (tx: RowTransaction) => Promise<T>): Promise<T> {
        const result = this.queue.then(() => work(this.tx));
        this.queue = result.catch(() => undefined);
        return result;
    }

    row(table: TableName, id: string): SyncRow | undefined {
        return this.rows.get(table)!.get(id);
    }

    isDirty(table: TableName, id: string): boolean {
        return this.dirty.get(table)!.has(id);
    }

    private readonly tx: RowTransaction = {
        get: async (table, ids) => ids.map((id) => this.rows.get(table)!.get(id)),
        put: async (table, rows) => {
            for (const row of rows) this.rows.get(table)!.set(row.id, structuredClone(row));
        },
        allIds: async (table) => [...this.rows.get(table)!.keys()],
        dirtyKeys: async (limit) =>
            TABLES.flatMap((table) =>
                [...this.dirty.get(table)!].map((id) => ({ table, id })),
            ).slice(0, limit),
        markDirty: async (table, ids) => ids.forEach((id) => this.dirty.get(table)!.add(id)),
        clearDirty: async (table, ids) => ids.forEach((id) => this.dirty.get(table)!.delete(id)),
        readMeta: async () => ({ ...this.meta }),
        writeMeta: async (meta) => {
            this.meta = { ...meta };
        },
    };
}
