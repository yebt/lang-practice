import { expect, test } from 'bun:test';
import { contentOrderSchema } from '@lp/contracts';
import { Hono } from 'hono';
import { createAi } from '../../src/ai';
import { openDatabase } from '../../src/db/database';
import { handleError } from '../../src/errors';
import { createQueue, createRunner } from '../../src/queue';
import { aiSettings, chat, dataOf, fakeFetch, FakeStore, FakeVectors, NOW } from '../ai/helpers';

const syllabus = {
    name: 'Cocina',
    focus: 'vocabulary',
    concepts: [
        {
            alias: 'a',
            label: 'Utensilios',
            difficulty: 'easy',
            targetWords: 5,
            targetExercises: 0,
            prerequisites: [],
        },
    ],
};
const sense = (translation: string) => ({
    partOfSpeech: 'noun',
    translations: [translation],
    definition: null,
    exampleEn: null,
    exampleEs: null,
    concepts: ['c1'],
    synonyms: [],
    antonyms: [],
    confusables: [],
});
const words = () =>
    chat({
        words: ['pan', 'pot', 'spoon', 'knife', 'fork'].map((english, index) => ({
            english,
            kind: 'word',
            senses: [sense(`cosa ${index}`)],
        })),
    });

function setup(replies: Response[]) {
    const fake = fakeFetch(replies);
    const knowledge = new FakeStore();
    const ai = createAi({ settings: () => aiSettings(), fetch: fake.fetch });
    const servicesFor = ai.services({
        store: knowledge,
        vectors: new FakeVectors([]),
        now: () => NOW,
    });
    const queue = createQueue({
        db: openDatabase(':memory:'),
        knowledge,
        run: createRunner({ servicesFor, knowledge }),
        now: () => NOW,
    });
    const app = new Hono<{ Variables: { userId: string } }>();
    app.onError(handleError);
    app.use('*', async (c, next) => {
        c.set('userId', 'local');
        await next();
    });
    app.route('/api/queue', queue.routes);
    const send = async (body: unknown) => {
        await app.request('/api/queue/orders', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });
        queue.worker.start();
        await queue.worker.idle();
        const response = await app.request(`/api/queue/orders/${(body as { id: string }).id}`);
        return contentOrderSchema.parse(await response.json());
    };
    return { ...fake, knowledge, send };
}

test('creates the topic, stores the words through the usual generation and skips a missing level', async () => {
    const t = setup([chat(syllabus), words()]);
    const order = await t.send({
        id: 'o1',
        topic: { name: 'Cocina' },
        kinds: ['words'],
        difficulties: ['easy', 'hard'],
        instructions: 'Cosas de una cocina de restaurante',
    });
    const topicId = t.knowledge.snapshot().topics[0]!.id;
    expect(order).toMatchObject({ state: 'done', topic: { id: topicId, name: 'Cocina' } });
    expect(order.tasks.map(({ kind, state, items }) => [kind, state, items])).toEqual([
        ['syllabus', 'done', 0],
        ['words', 'done', 5],
        ['words', 'skipped', 0],
    ]);
    expect(order.tasks[2]!.note).toBe('El temario no tiene puntos de nivel difícil para palabras.');
    expect(t.knowledge.snapshot().senses).toHaveLength(5);
    expect(dataOf(t.chats[1]!)).toMatchObject({
        count: 12,
        preference: 'Cosas de una cocina de restaurante',
    });
});

test('covering a level that is already covered asks for nothing', async () => {
    const t = setup([chat(syllabus), words()]);
    await t.send({ id: 'o1', topic: { name: 'Cocina' }, kinds: ['words'], difficulties: ['easy'] });
    const again = await t.send({
        id: 'o2',
        topic: { name: 'cocina' },
        kinds: ['words'],
        difficulties: ['easy'],
        amount: 'cover',
    });
    expect(again.tasks).toMatchObject([
        { state: 'skipped', note: 'Este nivel ya estaba cubierto.' },
    ]);
    expect(t.chats).toHaveLength(2);
});

test('without instructions the model gets no preference', async () => {
    const t = setup([chat(syllabus), words()]);
    await t.send({ id: 'o1', topic: { name: 'Cocina' }, kinds: ['words'], difficulties: ['easy'] });
    expect(dataOf(t.chats[1]!).preference).toBeUndefined();
});
