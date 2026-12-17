import Dexie, { type Table, type Transaction } from 'dexie';
import { TABLES, type Changes, type TableName } from '@lp/contracts';
import type { OutboxEntry } from '../queue/outbox';
import type { RowKey, RowStore, RowTransaction, SyncMeta, SyncRow } from './row-store';

interface MetaRow {
    key: 'sync';
    value: SyncMeta;
}

class Database extends Dexie {
    /** Keys of rows the server has not confirmed yet. */
    readonly dirty!: Table<RowKey, [TableName, string]>;
    readonly meta!: Table<MetaRow, string>;
    /** Content orders made without a connection; outside sync, sent once it returns. */
    readonly outbox!: Table<OutboxEntry, string>;

    constructor() {
        super('language-practice');
        this.version(1).stores({
            ...Object.fromEntries(TABLES.map((table) => [table, 'id'])),
            reviews: 'id, lessonId',
            dirty: '[table+id], table',
            meta: 'key',
        });
        this.version(2).stores({ outbox: 'id' });
    }

    rows<T extends TableName>(table: T): Table<Changes[T][number], string> {
        return this.table(table);
    }
}

export const db = new Database();

/** Every call names its transaction instead of relying on the one Dexie tracks across `await`. */
function bind(transaction: Transaction): RowTransaction {
    const rows = (table: TableName) => transaction.table<SyncRow, string>(table);
    const dirty = transaction.table<RowKey, [TableName, string]>('dirty');
    const meta = transaction.table<MetaRow, string>('meta');
    return {
        get: (table, ids) => rows(table).bulkGet(ids),
        put: async (table, values) => void (await rows(table).bulkPut(values)),
        allIds: (table) => rows(table).toCollection().primaryKeys(),
        dirtyKeys: (limit) => dirty.limit(limit).toArray(),
        markDirty: async (table, ids) =>
            void (await dirty.bulkPut(ids.map((id) => ({ table, id })))),
        clearDirty: (table, ids) => dirty.bulkDelete(ids.map((id) => [table, id])),
        readMeta: async () => (await meta.get('sync'))?.value ?? { serverId: null, cursor: 0 },
        writeMeta: async (value) => void (await meta.put({ key: 'sync', value })),
    };
}

const syncedTables = () => db.tables.filter((table) => table.name !== 'outbox');

export const dexieStore: RowStore = {
    transaction: (work) =>
        // It must be an async function: that is how Dexie knows to wait for native promises.
        db.transaction('rw', syncedTables(), async (transaction) => await work(bind(transaction))),
};
