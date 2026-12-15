import {
    changesSchema,
    emptyChanges,
    TABLES,
    type Changes,
    type TableName,
    type Topic,
} from '@lp/contracts';

/** What storage and sync need to know about a row, whatever its table. */
export type SyncRow = Pick<Topic, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>;
export interface RowKey {
    table: TableName;
    id: string;
}
export interface SyncMeta {
    serverId: string | null;
    cursor: number;
}

/** Small enough to be backed by IndexedDB in the app and by maps in the tests. */
export interface RowTransaction {
    get(table: TableName, ids: string[]): Promise<(SyncRow | undefined)[]>;
    put(table: TableName, rows: SyncRow[]): Promise<void>;
    allIds(table: TableName): Promise<string[]>;
    /** At most `limit` keys waiting to be pushed. */
    dirtyKeys(limit: number): Promise<RowKey[]>;
    markDirty(table: TableName, ids: string[]): Promise<void>;
    clearDirty(table: TableName, ids: string[]): Promise<void>;
    readMeta(): Promise<SyncMeta>;
    writeMeta(meta: SyncMeta): Promise<void>;
}
export interface RowStore {
    /** All or nothing. `work` may only await calls on its transaction. */
    transaction<T>(work: (tx: RowTransaction) => Promise<T>): Promise<T>;
}

export const rowsOf = (changes: Partial<Changes>, table: TableName): SyncRow[] =>
    changes[table] ?? [];

/** The table/row pairing is lost while iterating over tables; this is the one place to restore it. */
export function toChanges(groups: Map<TableName, SyncRow[]>): Changes {
    const changes: Record<TableName, SyncRow[]> = emptyChanges();
    for (const [table, rows] of groups) changes[table] = rows;
    return changes as Changes;
}

/**
 * Saves the learner's own edits. Rows are validated here because a single invalid one would make
 * the server reject every later sync. `updatedAt` always grows, even if this clock is behind.
 */
export async function writeLocal(
    store: RowStore,
    changes: Partial<Changes>,
    now: number,
): Promise<void> {
    const parsed = changesSchema.partial().parse(changes) as Partial<Changes>;
    await store.transaction(async (tx) => {
        for (const table of TABLES) {
            const rows = rowsOf(parsed, table);
            if (rows.length === 0) continue;
            const ids = rows.map((row) => row.id);
            const stored = await tx.get(table, ids);
            await tx.put(
                table,
                rows.map((row, i) => ({
                    ...row,
                    updatedAt: Math.max(now, (stored[i]?.updatedAt ?? -1) + 1),
                })),
            );
            await tx.markDirty(table, ids);
        }
    });
}

/** Rows that come from the server. A local row survives only if it is newer. */
export async function mergeRemote(tx: RowTransaction, incoming: Changes): Promise<void> {
    for (const table of TABLES) {
        const rows = rowsOf(incoming, table);
        if (rows.length === 0) continue;
        const stored = await tx.get(
            table,
            rows.map((row) => row.id),
        );
        const winners = rows.filter((row, i) => row.updatedAt >= (stored[i]?.updatedAt ?? -1));
        if (winners.length === 0) continue;
        await tx.put(table, winners);
        await tx.clearDirty(
            table,
            winners.map((row) => row.id),
        );
    }
}
