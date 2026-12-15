import { describe, expect, test } from 'bun:test';
import {
    emptyChanges,
    TABLES,
    type SyncRequest,
    type SyncResponse,
    type TableName,
    type Topic,
} from '@lp/contracts';
import { rowsOf, writeLocal, type SyncRow } from '../src/lib/storage/row-store';
import { createSyncClient } from '../src/lib/sync/sync-client';
import { MemoryStore } from './memory-store';

const topic = (id: string, updatedAt = 1, name = id): Topic => ({
    id,
    createdAt: 1,
    updatedAt,
    deletedAt: null,
    slug: id,
    name,
});

const reply = (over: Partial<SyncResponse> = {}): SyncResponse => ({
    serverId: 'server-a',
    cursor: 1,
    changes: emptyChanges(),
    hasMore: false,
    ...over,
});

/** Server that follows docs/ARCHITECTURE.md: rev per accepted write, bump on rejection. */
class FakeServer {
    rows = new Map<string, { table: TableName; row: SyncRow; rev: number }>();
    rev = 0;
    requests: SyncRequest[] = [];
    pageSize = 100;
    constructor(public serverId: string) {}

    exchange = async (request: SyncRequest): Promise<SyncResponse> => {
        this.requests.push(structuredClone(request));
        for (const table of TABLES) {
            for (const row of rowsOf(request.changes, table)) {
                const stored = this.rows.get(row.id);
                if (stored && stored.row.updatedAt === row.updatedAt) continue;
                if (stored && stored.row.updatedAt > row.updatedAt) stored.rev = ++this.rev;
                else this.rows.set(row.id, { table, row, rev: ++this.rev });
            }
        }
        const cursor = request.serverId === this.serverId ? request.cursor : 0;
        const pending = [...this.rows.values()]
            .filter((stored) => stored.rev > cursor)
            .sort((a, b) => a.rev - b.rev);
        const page = pending.slice(0, this.pageSize);
        const changes = emptyChanges();
        for (const { table, row } of page) (changes[table] as SyncRow[]).push(row);
        return {
            serverId: this.serverId,
            cursor: page.at(-1)?.rev ?? cursor,
            changes,
            hasMore: pending.length > page.length,
        };
    };
}

describe('sync client', () => {
    test('pushes local rows, clears their dirty mark and stores the cursor', async () => {
        const store = new MemoryStore();
        const server = new FakeServer('server-a');
        await writeLocal(store, { topics: [topic('t1')] }, 10);
        await createSyncClient(store, server.exchange).sync();
        expect(server.requests[0]!.changes.topics.map((t) => t.id)).toEqual(['t1']);
        expect(store.isDirty('topics', 't1')).toBe(false);
        expect(store.meta).toEqual({ serverId: 'server-a', cursor: 1 });
    });

    test('keeps the dirty mark and the newer text of a row edited in flight, then pushes it', async () => {
        const store = new MemoryStore();
        const server = new FakeServer('server-a');
        await writeLocal(store, { topics: [topic('t1', 1, 'first')] }, 10);
        let isFirst = true;
        const dirtyAfterFirst: boolean[] = [];
        await createSyncClient(store, async (request) => {
            if (!isFirst) dirtyAfterFirst.push(store.isDirty('topics', 't1'));
            const response = await server.exchange(request);
            if (isFirst) await writeLocal(store, { topics: [topic('t1', 1, 'second')] }, 20);
            isFirst = false;
            return response;
        }).sync();
        expect(dirtyAfterFirst).toEqual([true]);
        expect(server.requests.map((r) => r.changes.topics[0]?.name)).toEqual(['first', 'second']);
        expect(store.row('topics', 't1')).toMatchObject({ name: 'second' });
        expect(store.isDirty('topics', 't1')).toBe(false);
    });

    test('an edit made within the same millisecond still counts as a change', async () => {
        const store = new MemoryStore();
        await writeLocal(store, { topics: [topic('t1')] }, 10);
        await writeLocal(store, { topics: [topic('t1')] }, 10);
        expect(store.row('topics', 't1')!.updatedAt).toBe(11);
    });

    test('an edit wins over a row stamped by a clock that is ahead', async () => {
        const store = new MemoryStore();
        const server = new FakeServer('server-a');
        server.rows.set('t1', { table: 'topics', row: topic('t1', 5000, 'remote'), rev: 1 });
        server.rev = 1;
        const client = createSyncClient(store, server.exchange);
        await client.sync();
        await writeLocal(store, { topics: [topic('t1', 5000, 'mine')] }, 100);
        await client.sync();
        expect(server.rows.get('t1')!.row).toMatchObject({ name: 'mine', updatedAt: 5001 });
    });

    test('never replaces a dirty row with an older one', async () => {
        const store = new MemoryStore();
        await writeLocal(store, { topics: [topic('t1', 1, 'mine')] }, 100);
        const changes = { ...emptyChanges(), topics: [topic('t1', 50, 'old')] };
        await createSyncClient(store, async () => reply({ changes })).sync();
        expect(store.row('topics', 't1')).toMatchObject({ name: 'mine', updatedAt: 100 });
    });

    test('a row rejected by the server is replaced by the winner', async () => {
        const store = new MemoryStore();
        const server = new FakeServer('server-a');
        server.rows.set('t1', { table: 'topics', row: topic('t1', 900, 'winner'), rev: 1 });
        server.rev = 1;
        store.meta = { serverId: 'server-a', cursor: 1 };
        await writeLocal(store, { topics: [topic('t1', 1, 'loser')] }, 100);
        await createSyncClient(store, server.exchange).sync();
        expect(store.row('topics', 't1')).toMatchObject({ name: 'winner' });
        expect(store.isDirty('topics', 't1')).toBe(false);
    });

    test('follows hasMore until the last page, saving the cursor of each one', async () => {
        const store = new MemoryStore();
        const server = new FakeServer('server-a');
        server.pageSize = 2;
        for (let i = 1; i <= 5; i++) {
            server.rows.set(`t${i}`, { table: 'topics', row: topic(`t${i}`), rev: ++server.rev });
        }
        await createSyncClient(store, server.exchange).sync();
        expect(server.requests.map((r) => r.cursor)).toEqual([0, 2, 4]);
        expect(store.rows.get('topics')!.size).toBe(5);
        expect(store.meta.cursor).toBe(5);
    });

    test('a page without progress fails instead of looping forever', async () => {
        const client = createSyncClient(new MemoryStore(), async () =>
            reply({ cursor: 0, hasMore: true }),
        );
        await expect(client.sync()).rejects.toThrow();
    });

    test('a new serverId marks every row dirty and rebuilds the server', async () => {
        const store = new MemoryStore();
        const first = new FakeServer('server-a');
        await writeLocal(store, { topics: [topic('t1'), topic('t2')] }, 10);
        await createSyncClient(store, first.exchange).sync();
        await writeLocal(store, { topics: [{ ...topic('t2'), deletedAt: 20 }] }, 20);

        const rebuilt = new FakeServer('server-b');
        await createSyncClient(store, rebuilt.exchange).sync();
        expect([...rebuilt.rows.keys()].sort()).toEqual(['t1', 't2']);
        expect(rebuilt.rows.get('t2')!.row.deletedAt).toBe(20);
        expect(store.meta.serverId).toBe('server-b');
        expect(store.isDirty('topics', 't1')).toBe(false);
    });

    test('a server that changes identity on every reply does not loop forever', async () => {
        let n = 0;
        const store = new MemoryStore();
        store.meta = { serverId: 'old', cursor: 3 };
        const client = createSyncClient(store, async () => reply({ serverId: `s${n++}` }));
        await expect(client.sync()).rejects.toThrow();
    });

    test('splits a large push and sends all of it', async () => {
        const store = new MemoryStore();
        const server = new FakeServer('server-a');
        const topics = Array.from({ length: 7 }, (_, i) => topic(`t${i}`));
        await writeLocal(store, { topics }, 10);
        await createSyncClient(store, server.exchange, { batchSize: 3 }).sync();
        expect(server.rows.size).toBe(7);
        expect(Math.max(...server.requests.map((r) => r.changes.topics.length))).toBe(3);
    });

    test('a failed request leaves rows dirty and the next sync sends them', async () => {
        const store = new MemoryStore();
        const server = new FakeServer('server-a');
        let isDown = true;
        const client = createSyncClient(store, (request) =>
            isDown ? Promise.reject(new Error('down')) : server.exchange(request),
        );
        await writeLocal(store, { topics: [topic('t1')] }, 10);
        await expect(client.sync()).rejects.toThrow('down');
        expect(store.isDirty('topics', 't1')).toBe(true);
        isDown = false;
        await client.sync();
        expect(server.rows.has('t1')).toBe(true);
    });

    test('is single flight', async () => {
        const server = new FakeServer('server-a');
        const client = createSyncClient(new MemoryStore(), server.exchange);
        await Promise.all([client.sync(), client.sync(), client.sync()]);
        expect(server.requests).toHaveLength(1);
    });

    test('AI rows merge as clean and do not overwrite newer local edits', async () => {
        const store = new MemoryStore();
        await writeLocal(store, { topics: [topic('t1', 1, 'mine')] }, 100);
        const client = createSyncClient(store, async () => reply());
        await client.mergeClean({
            ...emptyChanges(),
            topics: [topic('t1', 50, 'old'), topic('t2', 50)],
        });
        expect(store.row('topics', 't1')).toMatchObject({ name: 'mine' });
        expect(store.isDirty('topics', 't1')).toBe(true);
        expect(store.isDirty('topics', 't2')).toBe(false);
    });
});

test('an invalid row is refused locally, so it can never block every later sync', async () => {
    const store = new MemoryStore();
    await expect(writeLocal(store, { topics: [topic('t1', 1, '   ')] }, 10)).rejects.toThrow();
    expect(store.row('topics', 't1')).toBeUndefined();
});
