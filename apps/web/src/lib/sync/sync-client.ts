import {
    TABLES,
    type Changes,
    type SyncRequest,
    type SyncResponse,
    type TableName,
} from '@lp/contracts';
import {
    mergeRemote,
    rowsOf,
    toChanges,
    type RowStore,
    type SyncRow,
    type SyncMeta,
} from '../storage/row-store';

export type Exchange = (request: SyncRequest) => Promise<SyncResponse>;
export interface SyncClient {
    /** Resolves once nothing is left to push or pull. Concurrent calls share one run. */
    sync(): Promise<void>;
    /** Rows the server already has (AI responses). */
    mergeClean(changes: Changes): Promise<void>;
}

const MAX_SERVER_CHANGES = 2;

export function createSyncClient(
    store: RowStore,
    exchange: Exchange,
    { batchSize = 500 }: { batchSize?: number } = {},
): SyncClient {
    let running: Promise<void> | null = null;

    async function run(): Promise<void> {
        let serverChanges = 0;
        let hasPending = true;
        while (hasPending) {
            const { meta, changes } = await store.transaction(async (tx) => {
                const groups = new Map<TableName, string[]>();
                for (const { table, id } of await tx.dirtyKeys(batchSize)) {
                    groups.set(table, [...(groups.get(table) ?? []), id]);
                }
                const rows = new Map<TableName, SyncRow[]>();
                for (const [table, ids] of groups) {
                    rows.set(
                        table,
                        (await tx.get(table, ids)).filter((row) => row !== undefined),
                    );
                }
                return { meta: await tx.readMeta(), changes: toChanges(rows) };
            });

            const response = await exchange({ ...meta, changes });

            if (meta.serverId !== null && meta.serverId !== response.serverId) {
                if (++serverChanges > MAX_SERVER_CHANGES) {
                    throw new Error('The server keeps changing its identity');
                }
                await adoptServer(response.serverId);
                continue;
            }
            if (response.hasMore && response.cursor <= meta.cursor) {
                throw new Error('The server reported more pages without advancing the cursor');
            }
            hasPending = (await applyResponse(changes, response)) || response.hasMore;
        }
    }

    /** The server lost its database (or is another one): everything here must reach it again. */
    function adoptServer(serverId: string): Promise<void> {
        return store.transaction(async (tx) => {
            // Another tab may have adopted it already.
            if ((await tx.readMeta()).serverId === serverId) return;
            for (const table of TABLES) await tx.markDirty(table, await tx.allIds(table));
            await tx.writeMeta({ serverId, cursor: 0 });
        });
    }

    /** Returns whether there are still rows to push. */
    function applyResponse(pushed: Changes, response: SyncResponse): Promise<boolean> {
        return store.transaction(async (tx) => {
            for (const table of TABLES) {
                const rows = rowsOf(pushed, table);
                if (rows.length === 0) continue;
                const current = await tx.get(
                    table,
                    rows.map((row) => row.id),
                );
                const unchanged = rows.filter((row, i) => current[i]?.updatedAt === row.updatedAt);
                await tx.clearDirty(
                    table,
                    unchanged.map((row) => row.id),
                );
            }
            await mergeRemote(tx, response.changes);
            const meta: SyncMeta = { serverId: response.serverId, cursor: response.cursor };
            await tx.writeMeta(meta);
            return (await tx.dirtyKeys(1)).length > 0;
        });
    }

    return {
        sync() {
            running ??= run().finally(() => {
                running = null;
            });
            return running;
        },
        mergeClean: (changes) => store.transaction((tx) => mergeRemote(tx, changes)),
    };
}
