import { describe, expect, test } from 'bun:test';
import { resolveTopicResponseSchema } from '@lp/contracts';
import { chat, concept, dataOf, harness, NOW, topic, userMessage } from './helpers';

const item = (alias: string, difficulty: string, words: number, exercises: number, pre = []) => ({
    alias,
    label: `Punto ${alias}`,
    difficulty,
    targetWords: words,
    targetExercises: exercises,
    prerequisites: pre as string[],
});
const toBe = {
    name: 'Verbo "to be"',
    focus: 'grammar',
    concepts: [
        item('a', 'easy', 0, 6),
        { ...item('b', 'easy', 2, 5), prerequisites: ['a', 'zzz', 'b'] },
        { ...item('c', 'hard', 0, 4), prerequisites: ['b'] },
    ],
};
const resolve = (query: string, kind = 'lesson') => ({ query, kind });

describe('POST /topics/resolve', () => {
    test('creates the topic with its syllabus and reports coverage', async () => {
        const t = harness({ replies: [chat(toBe)] });
        const { status, body } = await t.post('/topics/resolve', resolve('Verb to be'));
        expect(status).toBe(200);
        resolveTopicResponseSchema.parse(body);
        expect(body.match).toBe('created');
        expect(body.topic).toMatchObject({ slug: 'verb-to-be', name: 'Verbo "to be"' });
        expect(body.changes.topics).toEqual([body.topic]);
        expect(body.changes.concepts).toHaveLength(3);
        expect(body.changes.concepts[0]).toMatchObject({
            topicId: body.topic.id,
            label: 'Punto a',
            targetWords: 0,
            targetExercises: 6,
            createdAt: NOW,
            updatedAt: NOW,
        });
        expect(body.coverage.recommended).toBe('easy');
        expect(t.store.applied).toEqual([body.changes]);
        expect(dataOf(t.chats[0]!)).toEqual({ requestedTopic: 'Verb to be' });
    });

    test('prerequisites become edges; unknown aliases and self references do not', async () => {
        const t = harness({ replies: [chat(toBe)] });
        const { body } = await t.post('/topics/resolve', resolve('Verb to be'));
        const [a, b, c] = body.changes.concepts.map((row: any) => row.id);
        expect(body.changes.edges.map((e: any) => [e.relation, e.fromId, e.toId])).toEqual([
            ['prerequisite', b, a],
            ['prerequisite', c, b],
        ]);
    });

    test('an exact match needs neither chat nor embeddings', async () => {
        const seed = {
            topics: [topic('t1', 'Verb to be', 'verb-to-be')],
            concepts: [concept('c', 't1')],
        };
        const t = harness({ seed, embed: () => [1, 0] });
        const { body } = await t.post('/topics/resolve', resolve('  VERB to be '));
        expect(body).toMatchObject({ match: 'exact', topic: { id: 't1' } });
        expect(body.changes.topics).toEqual([]);
        expect(t.chats.length + t.embeddings.length).toBe(0);
        expect(t.store.applied).toHaveLength(0);
    });

    test('a close topic is reused; a distant one is not', async () => {
        const seed = {
            topics: [topic('t1', 'Verb to be', 'verb-to-be')],
            concepts: [concept('c', 't1')],
        };
        const vectors = [{ type: 'topic' as const, id: 't1', vector: [1, 0] }];
        const near = harness({ seed, vectors, embed: () => [1, 0.1] });
        const hit = await near.post('/topics/resolve', resolve('el verbo ser'));
        expect(hit.body).toMatchObject({ match: 'semantic', topic: { id: 't1' } });
        const far = harness({
            seed,
            vectors,
            embed: () => [1, 1],
            replies: [chat({ ...toBe, name: 'Comida', focus: 'mixed' })],
        });
        expect((await far.post('/topics/resolve', resolve('comida'))).body.match).toBe('created');
    });

    test('failing embeddings do not block the topic', async () => {
        const t = harness({ replies: [chat(toBe)] });
        const { body } = await t.post('/topics/resolve', resolve('Verb to be'));
        expect(t.embeddings).toHaveLength(1);
        expect(body.match).toBe('created');
    });

    test('backfills the syllabus of a topic without concepts', async () => {
        const seed = { topics: [topic('t1', 'Verb to be', 'verb-to-be')] };
        const t = harness({ seed, replies: [chat(toBe)] });
        const { body } = await t.post('/topics/resolve', resolve('verb to be'));
        expect(body).toMatchObject({ match: 'exact', topic: { id: 't1' } });
        expect(body.changes.topics).toEqual([]);
        expect(body.changes.concepts.every((c: any) => c.topicId === 't1')).toBe(true);
    });

    test('concurrent requests create the topic once', async () => {
        const t = harness({ replies: [chat(toBe)] });
        const [a, b] = await Promise.all([
            t.post('/topics/resolve', resolve('Verb to be', 'lesson')),
            t.post('/topics/resolve', resolve('verb to be', 'words')),
        ]);
        expect(a.body.topic.id).toBe(b.body.topic.id);
        expect([a.body.coverage.kind, b.body.coverage.kind]).toEqual(['lesson', 'words']);
        expect(t.chats).toHaveLength(1);
        expect(t.store.snapshot().topics).toHaveLength(1);
    });

    test('two wordings the model gives the same name end as one topic', async () => {
        const t = harness({ replies: [chat(toBe), chat(toBe)] });
        const [a, b] = await Promise.all([
            t.post('/topics/resolve', resolve('to be')),
            t.post('/topics/resolve', resolve('ser o estar')),
        ]);
        expect(a.body.topic.id).toBe(b.body.topic.id);
        expect(t.store.snapshot().topics).toHaveLength(1);
        expect(t.store.snapshot().concepts).toHaveLength(3);
    });

    test('a syllabus whose targets contradict its focus is sent back', async () => {
        const dishonest = { ...toBe, concepts: [item('a', 'easy', 15, 2)] };
        const t = harness({ replies: [chat(dishonest), chat(toBe)] });
        const { body } = await t.post('/topics/resolve', resolve('verb to be'));
        expect(userMessage(t.chats[1]!)).toContain('targetExercises');
        expect(body.changes.concepts).toHaveLength(3);
    });

    test('clamps targets, drops empty or repeated concepts', async () => {
        const messy = {
            ...toBe,
            concepts: [
                item('a', 'easy', 0, 50),
                item('b', 'easy', 0, 0),
                { ...item('c', 'hard', 0, 3), label: 'punto A' },
            ],
        };
        const t = harness({ replies: [chat(messy)] });
        const { body } = await t.post('/topics/resolve', resolve('verb to be'));
        expect(body.changes.concepts).toHaveLength(1);
        expect(body.changes.concepts[0].targetExercises).toBe(20);
    });

    test('a query without letters or digits → 400', async () => {
        expect((await harness().post('/topics/resolve', resolve('¿?'))).status).toBe(400);
    });
});
