import { describe, expect, test } from 'bun:test';
import { type Changes, type Concept, generateResponseSchema } from '@lp/contracts';
import {
    type Call,
    chat,
    concept,
    dataOf,
    exercise,
    harness,
    type HarnessOptions,
    type Reply,
    review,
    topic,
    userMessage,
} from './helpers';

const seedWith = (concepts: number, over: Partial<Changes> = {}): Partial<Changes> => ({
    topics: [topic('t1', 'Familia', 'familia')],
    concepts: Array.from({ length: concepts }, (_, i) =>
        concept(`k${i + 1}`, 't1', { targetWords: 20, targetExercises: 20 }),
    ),
    ...over,
});
const body = (kind: string, count = 10) => ({ topicId: 't1', kind, difficulty: 'easy', count });

const TYPES = ['translate_to_en', 'fill_blank'];
/** `size` exercises that nobody else writes, unless `name` is repeated. */
const exercises = (name: string, size: number, over: object = {}): Response =>
    chat({
        exercises: Array.from({ length: size }, (_, i) => ({
            type: TYPES[i % 2],
            prompt: i % 2 ? `The ${name}${i} ___ red.` : `La casa ${name}${i} es roja.`,
            hint: null,
            answers: [i % 2 ? 'is' : `The house ${name}${i} is red.`],
            options: null,
            concepts: ['c1'],
            senses: [],
            variationOf: null,
            ...over,
        })),
    });
const words = (...english: string[]): Response =>
    chat({
        words: english.map((word) => ({
            english: word,
            kind: 'word',
            senses: [
                {
                    partOfSpeech: 'noun',
                    translations: [`${word}-es`],
                    definition: null,
                    exampleEn: null,
                    exampleEs: null,
                    concepts: ['c1'],
                    synonyms: [],
                    antonyms: [],
                    confusables: [],
                },
            ],
        })),
    });
const named = (name: string, size: number) =>
    Array.from({ length: size }, (_, i) => `${name}${'abcdefghij'[i]}`);

/** `answer` gets the position of the batch, whatever the order in which the calls arrive. */
async function run(
    kind: string,
    answer: (batch: number, call: Call) => Response | Promise<Response>,
    options: HarnessOptions & { count?: number } = {},
) {
    const replies: Reply[] = Array.from(
        { length: 8 },
        () => (call: Call) => answer(call.body.messages[1].content.includes('k1"') ? 0 : 1, call),
    );
    const t = harness({ seed: seedWith(4), replies, ...options });
    const result = await t.post('/generate', body(kind, options.count));
    if (result.status === 200) generateResponseSchema.parse(result.body);
    return { ...t, ...result };
}
const labels = (call: Call, key = 'concepts'): string[] =>
    dataOf(call)[key].map((c: { label: string }) => c.label);

describe('division', () => {
    test.each([
        ['lesson', 'concepts'],
        ['variations', 'topicConcepts'],
        ['words', 'concepts'],
    ])('%s: two requests at once, each with its own concepts', async (kind, key) => {
        let open = 0;
        let most = 0;
        const t = await run(kind, async (batch) => {
            most = Math.max(most, ++open);
            await Bun.sleep(5);
            open--;
            return kind === 'words' ? words(...named(`w${batch}`, 6)) : exercises(`n${batch}`, 6);
        });
        expect(t.status).toBe(200);
        expect(most).toBe(2);
        expect(t.chats.map((call) => dataOf(call).count)).toEqual([6, 6]);
        expect(t.chats.map((call) => labels(call, key))).toEqual([
            ['Concepto k1', 'Concepto k3'],
            ['Concepto k2', 'Concepto k4'],
        ]);
        expect(t.store.applied[0]![kind === 'words' ? 'entries' : 'exercises']).toHaveLength(10);
        expect(t.lines.map((line) => /batch=(\S+)/.exec(line)?.[1]).sort()).toEqual(['1/2', '2/2']);
    });

    test('each batch links what it wrote to its own concepts', async () => {
        const t = await run('lesson', (batch) =>
            exercises(`n${batch}`, 6, { concepts: ['c2', 'c3'] }),
        );
        const linked = (name: string) =>
            t.body.changes.exercises.find((x: { prompt: string }) => x.prompt.includes(name))
                .conceptIds;
        expect(linked('n0')).toEqual(['k3']);
        expect(linked('n1')).toEqual(['k4']);
    });

    test('an odd count keeps its total', async () => {
        const t = await run('lesson', (batch) => exercises(`n${batch}`, 6), { count: 7 });
        expect(t.chats.map((call) => dataOf(call).count)).toEqual([5, 4]);
        expect(t.body.changes.exercises).toHaveLength(7);
    });

    test('the lesson alternates both batches, so both go from simpler to harder', async () => {
        const t = await run('lesson', (batch) => exercises(`n${batch}`, 6));
        const prompts: string[] = t.body.changes.exercises.map((x: any) => x.prompt);
        expect(prompts.map((prompt) => /n(\d)/.exec(prompt)![1]).join('')).toBe('0101010101');
        expect(t.body.changes.lessons[0].items.map((item: any) => item.itemId)).toEqual(
            t.body.changes.exercises.map((x: any) => x.id),
        );
    });

    test.each([
        ['a short request', 'lesson', 4, 5],
        ['a single concept for exercises', 'lesson', 1, 10],
        ['a single concept for words', 'words', 1, 10],
        ['a single concept for variations', 'variations', 1, 10],
    ])('%s is one request', async (_name, kind, concepts, count) => {
        const reply = () => (kind === 'words' ? words(...named('w', 12)) : exercises('n', 12));
        const t = await run(kind, reply, { seed: seedWith(concepts), count });
        expect(t.status).toBe(200);
        expect(t.chats).toHaveLength(1);
        expect(dataOf(t.chats[0]!).count).toBe(count + 2);
        expect(t.lines[0]).not.toContain('batch=');
    });

    test('mastered concepts reach both batches of variations', async () => {
        const other: Concept = concept('m1', 't2', { label: 'Negaciones' });
        const seed = seedWith(4, {
            topics: [topic('t1', 'Familia', 'familia'), topic('t2', 'Otro', 'otro')],
            exercises: [exercise('x1', { topicIds: ['t2'], conceptIds: ['m1'] })],
            reviews: Array.from({ length: 12 }, (_, i) =>
                review(`r${i}`, { verdict: 'correct', reviewedAt: (i + 1) * 86_400_000 }),
            ),
        });
        seed.concepts!.push(other);
        const t = await run('variations', (batch) => exercises(`n${batch}`, 6), { seed });
        expect(t.chats.map((call) => labels(call, 'masteredConcepts'))).toEqual([
            ['Negaciones'],
            ['Negaciones'],
        ]);
    });
});

describe('merging', () => {
    test('what both batches wrote is stored once', async () => {
        const t = await run('lesson', () => exercises('same', 6));
        expect(t.body.changes.exercises).toHaveLength(6);
        expect(t.body.skippedDuplicates).toBe(6);
    });

    test('a word given by both batches is one entry', async () => {
        const t = await run('words', (batch) => words('mother', ...named(`w${batch}`, 5)));
        const english: string[] = t.body.changes.entries.map((e: any) => e.english);
        expect(english.filter((word) => word === 'mother')).toHaveLength(1);
        expect(english).toHaveLength(10);
        expect(t.body.skippedDuplicates).toBe(1);
    });

    test('everything is stored in one step', async () => {
        const t = await run('words', (batch) => words(...named(`w${batch}`, 6)));
        expect(t.store.applied).toHaveLength(1);
    });

    test('only known content from both: asks again, excluding it', async () => {
        const known = ['Uno', 'Dos'].map((name, i) =>
            exercise(`x${i}`, {
                prompt: name,
                answers: [name === 'Uno' ? 'One' : 'Two'],
                topicIds: ['t1'],
                conceptIds: ['k1', 'k2', 'k3', 'k4'],
            }),
        );
        let calls = 0;
        const t = await run(
            'lesson',
            (batch) =>
                ++calls > 2
                    ? exercises(`n${batch}`, 6)
                    : chat({
                          exercises: known.flatMap(({ prompt, answers }) =>
                              ['translate_to_en', 'translate_to_en', 'translate_to_en'].map(
                                  (type) => ({
                                      type,
                                      prompt,
                                      hint: null,
                                      answers,
                                      options: null,
                                      concepts: [],
                                      senses: [],
                                      variationOf: null,
                                  }),
                              ),
                          ),
                      }),
            { seed: seedWith(4, { exercises: known }) },
        );
        // Each batch of one type is sent back once, then accepted.
        expect(t.chats.length).toBeGreaterThanOrEqual(4);
        expect(t.status).toBe(200);
    });
});

describe('quality of each batch', () => {
    test('only the batch that fails its check is repaired', async () => {
        const t = await run('lesson', (batch, call) =>
            batch === 0 && call.body.messages.length === 2
                ? exercises('few', 2)
                : exercises(`n${batch}`, 6),
        );
        expect(t.chats.map((call) => call.body.messages.length).sort()).toEqual([2, 2, 4]);
        expect(t.body.changes.exercises).toHaveLength(10);
    });

    test('half of its own share is enough for a batch', async () => {
        const t = await run('lesson', (batch) => exercises(`n${batch}`, batch === 0 ? 3 : 6));
        expect(t.chats).toHaveLength(2);
        expect(t.body.changes.exercises).toHaveLength(9);
    });

    test('a batch of one type is sent back, however small', async () => {
        const t = await run(
            'lesson',
            (batch, call) =>
                batch === 0 && call.body.messages.length === 2
                    ? exercises('flat', 1)
                    : exercises(`n${batch}`, 4),
            { count: 6 },
        );
        const repair = t.chats.find((call) => call.body.messages.length === 4)!;
        expect(userMessage(repair)).toContain('Mix the four exercise types');
    });
});

describe('failures', () => {
    const denied = () => Response.json({}, { status: 402 });

    test.each([0, 1])('batch %i failing keeps what the other wrote', async (broken) => {
        for (const kind of ['lesson', 'words']) {
            const t = await run(kind, (batch) => {
                if (batch === broken) return denied();
                return kind === 'words' ? words(...named('w', 6)) : exercises('n', 6);
            });
            expect(t.status).toBe(200);
            expect(t.chats).toHaveLength(2);
            expect(t.store.applied[0]![kind === 'words' ? 'senses' : 'exercises']).toHaveLength(6);
        }
    });

    test('both failing reports the first one and stores nothing', async () => {
        const t = await run('lesson', (batch) =>
            batch === 0 ? denied() : Response.json({}, { status: 404 }),
        );
        expect(t).toMatchObject({ status: 502, body: { error: { code: 'ai_rejected' } } });
        expect(t.body.error.message).toMatch(/créditos/);
        expect(t.store.applied).toHaveLength(0);
    });

    test('cancelling drops a finished batch too', async () => {
        const controller = new AbortController();
        const t = await run(
            'lesson',
            (batch, { signal }) =>
                batch === 0
                    ? exercises('n', 6)
                    : new Promise<Response>((_, reject) => {
                          signal!.addEventListener('abort', () => reject(signal!.reason));
                          setTimeout(() => controller.abort(), 10);
                      }),
            { signal: controller.signal },
        );
        expect(t.status).not.toBe(200);
        expect(t.chats).toHaveLength(2);
        expect(t.store.applied).toHaveLength(0);
    });
});
