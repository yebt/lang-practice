import { describe, expect, test } from 'bun:test';
import { syncResponseSchema } from '@lp/contracts';
import { LOCAL_USER_ID } from '../../src/ports';
import { changes, createTestApp, entry, review, sense, topic } from './helpers';

describe('POST /api/sync', () => {
    test('first contact returns the server id and every row', async () => {
        const { store, sync } = createTestApp();
        store.apply(LOCAL_USER_ID, changes({ topics: [topic('t1')], entries: [entry('e1')] }));
        const response = await sync();
        expect(syncResponseSchema.parse(response)).toEqual(response);
        expect(response.serverId).toBeString();
        expect(response.changes.topics).toEqual([topic('t1')]);
        expect(response.changes.entries).toEqual([entry('e1')]);
        expect(response.hasMore).toBe(false);
    });

    test('accepted rows reach another client exactly once', async () => {
        const { sync } = createTestApp();
        const { serverId, cursor } = await sync();
        await sync({ serverId, cursor, changes: changes({ topics: [topic('t1')] }) });
        const other = await sync({ serverId, cursor });
        expect(other.changes.topics).toEqual([topic('t1')]);
        const again = await sync({ serverId, cursor: other.cursor });
        expect(again.changes.topics).toEqual([]);
        expect(again.cursor).toBe(other.cursor);
    });

    test('a newer row wins, including tombstones', async () => {
        const { store, sync } = createTestApp();
        await sync({ changes: changes({ topics: [topic('t1')] }) });
        await sync({ changes: changes({ topics: [topic('t1', { name: 'New', updatedAt: 2 })] }) });
        expect(store.snapshot(LOCAL_USER_ID).topics[0]?.name).toBe('New');

        const tombstone = topic('t1', { updatedAt: 3, deletedAt: 3 });
        await sync({ changes: changes({ topics: [tombstone] }) });
        expect(store.snapshot(LOCAL_USER_ID).topics).toEqual([]);
        expect((await sync()).changes.topics).toEqual([tombstone]);
    });

    test('a rejected row sends the winner back to a client that had already seen it', async () => {
        const { sync } = createTestApp();
        const winner = topic('t1', { name: 'Winner', updatedAt: 5 });
        const { serverId, cursor } = await sync({ changes: changes({ topics: [winner] }) });
        const loser = topic('t1', { name: 'Loser', updatedAt: 4 });
        const response = await sync({ serverId, cursor, changes: changes({ topics: [loser] }) });
        expect(response.changes.topics).toEqual([winner]);
        expect(response.cursor).toBeGreaterThan(cursor);
    });

    test('replaying a request neither writes nor bumps', async () => {
        const { sync } = createTestApp();
        const request = { changes: changes({ topics: [topic('t1')], reviews: [review('r1')] }) };
        const first = await sync(request);
        const replay = await sync({ ...request, serverId: first.serverId, cursor: first.cursor });
        expect(replay.cursor).toBe(first.cursor);
        expect(replay.changes.topics).toEqual([]);
    });

    test('an unknown server id answers from cursor 0', async () => {
        const { sync } = createTestApp();
        const { cursor } = await sync({ changes: changes({ topics: [topic('t1')] }) });
        const response = await sync({ serverId: 'another-database', cursor: cursor + 100 });
        expect(response.changes.topics).toEqual([topic('t1')]);
        expect(response.cursor).toBe(cursor);
    });

    test('accepts rows whose references have not arrived yet', async () => {
        const { store, sync } = createTestApp();
        await sync({ changes: changes({ senses: [sense('s1', 'missing')] }) });
        expect(store.snapshot(LOCAL_USER_ID).senses).toHaveLength(1);
    });

    test('pages in a stable order and loses nothing when rows change in between', async () => {
        const { sync } = createTestApp({ syncPageSize: 3 });
        const topics = Array.from({ length: 8 }, (_, i) => topic(`t${i}`));
        const first = await sync({ changes: changes({ topics }) });
        expect(first.changes.topics.map((t) => t.id)).toEqual(['t0', 't1', 't2']);
        expect(first.hasMore).toBe(true);

        // t0 was already delivered, t7 was not; both move to the end.
        await sync({
            serverId: first.serverId,
            cursor: first.cursor,
            changes: changes({
                topics: [
                    topic('t0', { name: 'Edited', updatedAt: 2 }),
                    topic('t7', { name: 'Edited', updatedAt: 2 }),
                ],
            }),
        });

        const seen = new Map(first.changes.topics.map((t) => [t.id, t]));
        let page = first;
        let pages = 1;
        while (page.hasMore) {
            page = await sync({ serverId: page.serverId, cursor: page.cursor });
            for (const row of page.changes.topics) seen.set(row.id, row);
            pages++;
        }
        expect(pages).toBe(3);
        expect(seen.size).toBe(8);
        expect(seen.get('t0')?.name).toBe('Edited');
        expect(seen.get('t7')?.name).toBe('Edited');
    });

    test('a page that fits exactly reports no more', async () => {
        const { sync } = createTestApp({ syncPageSize: 2 });
        const response = await sync({ changes: changes({ topics: [topic('a'), topic('b')] }) });
        expect(response.hasMore).toBe(false);
    });

    test('one invalid row rejects the whole request', async () => {
        const { post, store } = createTestApp();
        const bad = { ...topic('t2'), name: '' };
        const response = await post('/api/sync', {
            serverId: null,
            cursor: 0,
            changes: changes({ topics: [topic('t1'), bad] }),
        });
        expect(response.status).toBe(400);
        expect(store.snapshot(LOCAL_USER_ID).topics).toEqual([]);
    });

    test('accepts a large rebuild but limits other routes', async () => {
        const { sync, post } = createTestApp();
        const reviews = Array.from({ length: 6000 }, (_, i) => review(`r${i}`));
        expect(JSON.stringify(reviews).length).toBeGreaterThan(1024 * 1024);
        expect((await sync({ changes: changes({ reviews }) })).hasMore).toBe(true);
        const rejected = await post('/api/ai/explain', { pad: 'x'.repeat(2 * 1024 * 1024) });
        expect(rejected.status).toBe(413);
    });
});
