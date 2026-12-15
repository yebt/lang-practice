import { expect, test } from 'bun:test';
import { graphResponseSchema, type GraphResponse } from '@lp/contracts';
import { LOCAL_USER_ID } from '../../src/ports';
import { changes, concept, createTestApp, edge, entry, exercise, sense, topic } from './helpers';

function seeded() {
    const context = createTestApp();
    context.store.apply(
        LOCAL_USER_ID,
        changes({
            topics: [topic('t1', { name: 'Phones' })],
            concepts: [concept('c1', 't1')],
            entries: [entry('e1', { english: 'call' }), entry('e2', { english: 'ring' })],
            senses: [
                sense('s1', 'e1', {
                    topicIds: ['t1'],
                    conceptIds: ['c1'],
                    translations: ['llamar'],
                }),
                sense('s2', 'e2'),
            ],
            exercises: [exercise('x1', { senseIds: ['s1'], topicIds: ['t1'] })],
            edges: [edge('g1', ['sense', 's1'], ['sense', 's2'])],
        }),
    );
    const graph = async (path: string) => {
        const response = await context.app.request(`/api/graph/${path}`);
        expect(response.status).toBe(200);
        return graphResponseSchema.parse(await response.json());
    };
    return { ...context, graph };
}
const depths = (g: GraphResponse) =>
    Object.fromEntries(g.nodes.map((n) => [`${n.type}:${n.id}`, n.depth]));

test('walks structural and semantic edges in both directions', async () => {
    const { graph } = seeded();
    const result = await graph('sense/s1');
    expect(depths(result)).toEqual({
        'sense:s1': 0,
        'entry:e1': 1,
        'topic:t1': 1,
        'concept:c1': 1,
        'exercise:x1': 1,
        'sense:s2': 1,
    });
    expect(result.nodes.find((n) => n.id === 's1')?.label).toBe('llamar');
    expect(result.nodes.find((n) => n.id === 'e1')?.label).toBe('call');
    expect(result.edges).toContainEqual({
        fromType: 'sense',
        fromId: 's1',
        toType: 'sense',
        toId: 's2',
        relation: 'synonym',
    });
    // Edges among neighbours are included, not only those of the start node.
    expect(result.edges.some((e) => e.fromId === 'c1' && e.toId === 't1')).toBe(true);
});

test('depth reaches further and keeps the shortest distance through cycles', async () => {
    const { graph } = seeded();
    expect(depths(await graph('entry/e2?depth=1'))).toEqual({ 'entry:e2': 0, 'sense:s2': 1 });
    const far = depths(await graph('entry/e2?depth=3'));
    expect(far).toEqual({
        'entry:e2': 0,
        'sense:s2': 1,
        'sense:s1': 2,
        'entry:e1': 3,
        'topic:t1': 3,
        'concept:c1': 3,
        'exercise:x1': 3,
    });
});

test('ignores deleted nodes, deleted edges, dangling references and old references', async () => {
    const { graph, store } = seeded();
    store.apply(
        LOCAL_USER_ID,
        changes({
            edges: [edge('g1', ['sense', 's1'], ['sense', 's2'], { updatedAt: 2, deletedAt: 2 })],
            exercises: [exercise('x1', { updatedAt: 2, deletedAt: 2 })],
            senses: [sense('s1', 'e1', { updatedAt: 2, topicIds: ['missing'], conceptIds: [] })],
        }),
    );
    expect(depths(await graph('sense/s1?depth=3'))).toEqual({ 'sense:s1': 0, 'entry:e1': 1 });
});

test('links appear when the referenced row arrives later', async () => {
    const { graph, store } = seeded();
    store.apply(LOCAL_USER_ID, changes({ senses: [sense('s3', 'late')] }));
    store.apply(LOCAL_USER_ID, changes({ entries: [entry('late')] }));
    expect(depths(await graph('entry/late'))).toEqual({ 'entry:late': 0, 'sense:s3': 1 });
});

test('bounds the number of nodes, nearest first', async () => {
    const { graph, store } = seeded();
    store.apply(
        LOCAL_USER_ID,
        changes({
            topics: [topic('hub')],
            concepts: Array.from({ length: 500 }, (_, i) => concept(`h${i}`, 'hub')),
        }),
    );
    const result = await graph('concept/h0?depth=3');
    expect(result.nodes).toHaveLength(200);
    expect(result.nodes.slice(0, 2).map((n) => n.id)).toEqual(['h0', 'hub']);
    const ids = new Set(result.nodes.map((n) => n.id));
    expect(result.edges.every((e) => ids.has(e.fromId) && ids.has(e.toId))).toBe(true);
});

test('never crosses users', async () => {
    const { app, graph, store } = seeded();
    store.apply('other', changes({ topics: [topic('o1')], concepts: [concept('o2', 't1')] }));
    expect((await app.request('/api/graph/topic/o1')).status).toBe(404);
    expect(depths(await graph('topic/t1'))).not.toHaveProperty('concept:o2');
});

test.each([
    ['topic/nope', 404],
    ['review/r1', 404],
    ['topic/t1?depth=0', 400],
    ['topic/t1?depth=4', 400],
    ['topic/t1?depth=x', 400],
])('%s answers %i', async (path, status) => {
    const { app } = seeded();
    expect((await app.request(`/api/graph/${path}`)).status).toBe(status);
});
