import { describe, expect, test } from 'bun:test';
import { generateResponseSchema, type Changes } from '@lp/contracts';
import {
    chat,
    concept,
    dataOf,
    entry,
    exercise,
    harness,
    type HarnessOptions,
    NOW,
    review,
    sense,
    topic,
} from './helpers';

const body = (kind: string, count = 2, over = {}) => ({
    topicId: 't1',
    kind,
    difficulty: 'easy',
    count,
    ...over,
});
const baseSeed = (over: Partial<Changes> = {}): Partial<Changes> => ({
    topics: [topic('t1', 'Familia', 'familia')],
    concepts: [concept('k1', 't1', { label: 'Padres' }), concept('k2', 't1', { label: 'Tíos' })],
    ...over,
});
const run = async (options: HarnessOptions, request: unknown) => {
    const t = harness(options);
    const result = await t.post('/generate', request);
    if (result.status === 200) generateResponseSchema.parse(result.body);
    return { ...t, ...result };
};

const wordSense = (translations: string[], over = {}) => ({
    partOfSpeech: 'noun',
    translations,
    definition: null,
    exampleEn: null,
    exampleEs: null,
    concepts: ['c1'],
    synonyms: [],
    antonyms: [],
    confusables: [],
    ...over,
});
const word = (english: string, ...senses: unknown[]) => ({ english, kind: 'word', senses });
const words = (...list: unknown[]) => chat({ words: list });

const toEn = (prompt: string, answer: string, over = {}) => ({
    type: 'translate_to_en',
    prompt,
    hint: null,
    answers: [answer],
    options: null,
    concepts: ['c1'],
    senses: [],
    variationOf: null,
    ...over,
});
const blank = (prompt: string, answer: string, over = {}) =>
    toEn(prompt, answer, { type: 'fill_blank', ...over });
const exercises = (...list: unknown[]) => chat({ exercises: list });

test('an unknown topic → 404 without calling the model', async () => {
    const t = await run({ seed: {} }, body('words'));
    expect(t).toMatchObject({ status: 404, body: { error: { code: 'not_found' } } });
    expect(t.chats).toHaveLength(0);
});

describe('words', () => {
    test('creates entries and senses linked to the topic and its concepts', async () => {
        const t = await run(
            {
                seed: baseSeed(),
                replies: [
                    words(
                        word('mother', wordSense(['madre', 'mamá'], { concepts: ['c1', 'c9'] })),
                        word('uncle', wordSense(['tío'], { concepts: ['c2'] })),
                    ),
                ],
            },
            body('words'),
        );
        const { changes, lessonId, skippedDuplicates } = t.body;
        expect(changes.entries.map((e: any) => e.english)).toEqual(['mother', 'uncle']);
        expect(changes.senses[0]).toMatchObject({
            entryId: changes.entries[0].id,
            translations: ['madre', 'mamá'],
            difficulty: 'easy',
            topicIds: ['t1'],
            conceptIds: ['k1'],
            source: 'ai',
            createdAt: NOW,
            updatedAt: NOW,
        });
        expect(changes.senses[1].conceptIds).toEqual(['k2']);
        expect(lessonId).toBeNull();
        expect(skippedDuplicates).toBe(0);
        expect(t.store.applied).toEqual([changes]);
    });

    test('focuses on the concepts that are missing and excludes what exists', async () => {
        const seed = baseSeed({
            entries: [entry('e1', 'mother'), entry('e2', 'father')],
            senses: [
                sense('s1', 'e1', { topicIds: ['t1'], conceptIds: ['k1'] }),
                sense('s2', 'e2', { topicIds: ['t1'], conceptIds: ['k1'] }),
            ],
        });
        const t = await run(
            { seed, replies: [words(word('uncle', wordSense(['tío'])))] },
            body('words', 1),
        );
        const data = dataOf(t.chats[0]!);
        expect(data.concepts).toEqual([{ alias: 'c1', label: 'Tíos' }]);
        expect(data.existing.sort()).toEqual(['father', 'mother']);
        expect(t.body.changes.senses[0].conceptIds).toEqual(['k2']);
        expect(JSON.stringify(data)).not.toContain('k2');
    });

    test('reuses an existing entry and skips a repeated sense', async () => {
        const seed = baseSeed({
            entries: [entry('e1', 'Call')],
            senses: [
                sense('s1', 'e1', {
                    translations: ['llamada'],
                    topicIds: ['t1'],
                    conceptIds: ['k1'],
                }),
            ],
        });
        const t = await run(
            {
                seed,
                replies: [
                    words(
                        word(
                            'call',
                            wordSense(['Llamada', 'telefonazo']),
                            wordSense(['llamar'], { partOfSpeech: 'verb' }),
                        ),
                    ),
                ],
            },
            body('words', 1),
        );
        expect(t.body.changes.entries).toEqual([]);
        expect(t.body.changes.senses).toHaveLength(1);
        expect(t.body.changes.senses[0]).toMatchObject({ entryId: 'e1', partOfSpeech: 'verb' });
        expect(t.body.skippedDuplicates).toBe(1);
    });

    test('merges the same word given twice and honours count', async () => {
        const reply = words(
            word('to call', wordSense(['llamar'], { partOfSpeech: 'verb' })),
            word('call', wordSense(['llamada'])),
            word('aunt', wordSense(['tía'])),
            word('uncle', wordSense(['tío'])),
        );
        const t = await run({ seed: baseSeed(), replies: [reply] }, body('words', 2));
        expect(t.body.changes.entries.map((e: any) => e.english)).toEqual(['call', 'aunt']);
        expect(t.body.changes.senses).toHaveLength(3);
    });

    test('a similar sense of the same word is a duplicate; a synonym is not', async () => {
        const seed = baseSeed({
            entries: [entry('e1', 'big')],
            senses: [sense('s1', 'e1', { partOfSpeech: 'adjective', translations: ['grande'] })],
        });
        const adjective = { partOfSpeech: 'adjective' };
        const t = await run(
            {
                seed,
                vectors: [{ type: 'sense', id: 's1', vector: [1, 0] }],
                embed: () => [1, 0],
                replies: [
                    words(
                        word('big', wordSense(['de gran tamaño'], adjective)),
                        word('large', wordSense(['amplio'], adjective)),
                    ),
                ],
            },
            body('words'),
        );
        expect(t.body.changes.entries.map((e: any) => e.english)).toEqual(['large']);
        expect(t.body.skippedDuplicates).toBe(1);
    });

    test('relates only senses that exist, once, never to itself', async () => {
        const seed = baseSeed({
            entries: [entry('e1', 'mom')],
            senses: [sense('s1', 'e1', { translations: ['mamá'] })],
        });
        const t = await run(
            {
                seed,
                replies: [
                    words(
                        word(
                            'mother',
                            wordSense(['madre'], {
                                synonyms: ['mom', 'Mom', 'mother', 'ghost'],
                                antonyms: ['father'],
                            }),
                        ),
                        word('father', wordSense(['padre'], { antonyms: ['mother'] })),
                    ),
                ],
            },
            body('words'),
        );
        const [mother, father] = t.body.changes.senses.map((s: any) => s.id);
        expect(t.body.changes.edges.map((e: any) => [e.relation, e.fromId, e.toId])).toEqual([
            ['synonym', mother, 's1'],
            ['antonym', mother, father],
        ]);
    });

    test('all duplicates: asks once more, then fails with a clear message', async () => {
        const seed = baseSeed({
            entries: [entry('e1', 'mother')],
            senses: [
                sense('s1', 'e1', {
                    translations: ['madre'],
                    topicIds: ['t1'],
                    conceptIds: ['k1'],
                }),
            ],
        });
        const repeated = () => words(word('mother', wordSense(['madre'])));
        const ok = await run(
            { seed, replies: [repeated(), words(word('aunt', wordSense(['tía'])))] },
            body('words', 1),
        );
        expect(ok.body.skippedDuplicates).toBe(1);
        expect(ok.body.changes.senses).toHaveLength(1);

        const ko = await run({ seed, replies: [repeated(), repeated()] }, body('words', 1));
        expect(ko).toMatchObject({ status: 502, body: { error: { code: 'ai_invalid_output' } } });
        expect(ko.body.error.message).toMatch(/ya/);
        expect(ko.store.applied).toHaveLength(0);
    });
});

describe('lesson', () => {
    const seed = baseSeed({
        entries: [entry('e1', 'mother')],
        senses: [sense('s1', 'e1', { translations: ['madre'], topicIds: ['t1'] })],
    });

    test('creates linked exercises and a lesson ready to start', async () => {
        const reply = exercises(
            toEn('Ella es mi madre.', 'She is my mother.', { senses: ['s1', 's7'] }),
            blank('He ___ my uncle.', 'is', { concepts: ['c2', 'nope'] }),
        );
        const t = await run({ seed, replies: [reply] }, body('lesson'));
        const { changes, lessonId } = t.body;
        expect(changes.exercises[0]).toMatchObject({
            senseIds: ['s1'],
            conceptIds: ['k1'],
            topicIds: ['t1'],
            isVariation: false,
            source: 'ai',
            difficulty: 'easy',
        });
        expect(changes.exercises[1].conceptIds).toEqual(['k2']);
        expect(changes.lessons).toHaveLength(1);
        expect(changes.lessons[0]).toMatchObject({
            id: lessonId,
            mode: 'topic',
            topicId: 't1',
            completedAt: null,
            items: changes.exercises.map((x: any) => ({
                itemType: 'exercise',
                itemId: x.id,
                direction: 'none',
            })),
        });
        expect(changes.lessons[0].title).toContain('Familia');
        expect(dataOf(t.chats[0]!).vocabulary).toEqual([
            { alias: 's1', english: 'mother', spanish: ['madre'] },
        ]);
    });

    test('drops invalid items when enough remain', async () => {
        const reply = exercises(
            toEn('Ella es mi madre.', 'She is my mother.'),
            blank('He is my uncle.', 'is'),
        );
        const t = await run({ seed, replies: [reply] }, body('lesson'));
        expect(t.body.changes.exercises).toHaveLength(1);
        expect(t.chats).toHaveLength(1);
    });

    test('asks for a repair when too few remain', async () => {
        const broken = exercises(blank('He is my uncle.', 'is'));
        const fixed = exercises(blank('He ___ my uncle.', 'is'));
        const t = await run({ seed, replies: [broken, fixed] }, body('lesson'));
        expect(t.chats).toHaveLength(2);
        expect(t.body.changes.exercises).toHaveLength(1);
    });

    test('nothing usable after the repair → ai_invalid_output, nothing stored', async () => {
        const broken = () => exercises(blank('He is my uncle.', 'is'));
        const t = await run({ seed, replies: [broken(), broken()] }, body('lesson'));
        expect(t).toMatchObject({ status: 502, body: { error: { code: 'ai_invalid_output' } } });
        expect(t.store.applied).toHaveLength(0);
    });

    test('concurrent identical requests do not store the same exercise twice', async () => {
        const reply = () => exercises(toEn('Él es mi tío.', 'He is my uncle.'));
        const t = harness({ seed, replies: [reply(), reply(), reply()] });
        const results = await Promise.all([
            t.post('/generate', body('lesson', 1)),
            t.post('/generate', body('lesson', 1)),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 502]);
        expect(t.store.snapshot().exercises).toHaveLength(1);
    });

    test('skips repeated exercises, also inside the same reply', async () => {
        const withExisting = {
            ...seed,
            exercises: [
                exercise('x1', {
                    prompt: 'Ella es mi madre',
                    answers: ['She is my mother'],
                    topicIds: ['t1'],
                    conceptIds: ['k1'],
                }),
            ],
        };
        const reply = exercises(
            toEn('¡Ella es mi madre!', "She's my mother."),
            toEn('Él es mi tío.', 'He is my uncle.'),
            toEn('Él es mi tío', "He's my uncle"),
        );
        const t = await run({ seed: withExisting, replies: [reply] }, body('lesson'));
        expect(t.body.changes.exercises).toHaveLength(1);
        expect(t.body.skippedDuplicates).toBe(2);
    });

    test('a question is not a repetition of its statement', async () => {
        const reply = exercises(
            toEn('Ella es tu tía.', 'She is your aunt.'),
            toEn('¿Ella es tu tía?', 'Is she your aunt?'),
        );
        const t = await run({ seed, replies: [reply] }, body('lesson'));
        expect(t.body.changes.exercises).toHaveLength(2);
    });

    test('skips what embeddings say is the same', async () => {
        const reply = exercises(
            toEn('Ella es mi mamá.', 'She is my mom.'),
            toEn('Él es mi tío.', 'He is my uncle.'),
            toEn('Él es mi tío querido.', 'He is my dear uncle.'),
        );
        const t = await run(
            {
                seed: {
                    ...seed,
                    exercises: [
                        exercise('x1', {
                            prompt: 'Es mi madre.',
                            topicIds: ['t1'],
                            conceptIds: ['k1'],
                        }),
                    ],
                },
                vectors: [{ type: 'exercise', id: 'x1', vector: [1, 0] }],
                embed: (text) => (text.includes('tío') ? [0, 1] : [1, 0.01]),
                replies: [reply],
            },
            body('lesson', 3),
        );
        expect(t.body.changes.exercises.map((x: any) => x.prompt)).toEqual(['Él es mi tío.']);
        expect(t.body.skippedDuplicates).toBe(2);
    });

    test('rows deleted while the model was working are not linked', async () => {
        const t = harness({
            seed,
            replies: [
                () => {
                    t.store.snapshot = () => ({ ...original(), senses: [] });
                    return exercises(
                        toEn('Ella es mi madre.', 'She is my mother.', { senses: ['s1'] }),
                    );
                },
            ],
        });
        const original = t.store.snapshot.bind(t.store);
        const { body: result } = await t.post('/generate', body('lesson', 1));
        expect(result.changes.exercises[0].senseIds).toEqual([]);
    });
});

describe('content the learner already has', () => {
    const LATER = NOW + 5_000;
    const known = (over = {}) =>
        sense('s1', 'e1', {
            translations: ['madre', 'mi traducción'],
            definition: 'Nota propia',
            difficulty: 'hard',
            topicIds: ['other'],
            conceptIds: ['kx'],
            ...over,
        });
    const single = (over: Partial<Changes> = {}) =>
        baseSeed({
            concepts: [concept('k1', 't1', { targetWords: 1, targetExercises: 1 })],
            entries: [entry('e1', 'mother')],
            senses: [known()],
            ...over,
        });
    const mother = () => words(word('mother', wordSense(['madre', 'mamá'])));

    test('a known word is linked, completes the level and needs no second call', async () => {
        const t = await run({ seed: single(), replies: [mother()] }, body('words', 1));
        expect(t.status).toBe(200);
        expect(t.chats).toHaveLength(1);
        expect(t.body.skippedDuplicates).toBe(1);
        expect(t.body.changes.entries).toEqual([]);
        expect(t.body.changes.senses).toEqual([
            { ...known(), topicIds: ['other', 't1'], conceptIds: ['kx', 'k1'], updatedAt: NOW },
        ]);
        expect(t.store.applied).toEqual([t.body.changes]);
    });

    test('updatedAt always moves forward', async () => {
        const seed = single({ senses: [known({ updatedAt: LATER })] });
        const t = await run({ seed, replies: [mother()] }, body('words', 1));
        expect(t.body.changes.senses[0].updatedAt).toBe(LATER + 1);
    });

    test('a sense that embeddings call the same is linked too', async () => {
        const t = await run(
            {
                seed: single(),
                vectors: [{ type: 'sense', id: 's1', vector: [1, 0] }],
                embed: () => [1, 0],
                replies: [words(word('mother', wordSense(['mamá'])))],
            },
            body('words', 1),
        );
        expect(t.body.changes.senses).toMatchObject([{ id: 's1', conceptIds: ['kx', 'k1'] }]);
    });

    test('an edit made while the model was working survives', async () => {
        const edited = known({ translations: ['madre', 'editada'], updatedAt: 50 });
        const t = harness({
            seed: single(),
            replies: [
                () => {
                    t.store.apply('local', { ...t.store.snapshot(), senses: [edited] });
                    return mother();
                },
            ],
        });
        const { body: result } = await t.post('/generate', body('words', 1));
        expect(result.changes.senses[0]).toMatchObject({
            translations: ['madre', 'editada'],
            conceptIds: ['kx', 'k1'],
        });
    });

    test('links that leave the concepts incomplete are kept and one more call is made', async () => {
        const seed = single({ concepts: [concept('k1', 't1', { targetWords: 3 })] });
        const t = await run(
            { seed, replies: [mother(), words(word('aunt', wordSense(['tía'])))] },
            body('words', 1),
        );
        expect(t.chats).toHaveLength(2);
        expect(t.body.changes.senses.map((s: any) => s.translations[0])).toEqual(['madre', 'tía']);
    });

    test('the second call failing does not undo the success', async () => {
        const seed = single({ concepts: [concept('k1', 't1', { targetWords: 3 })] });
        const denied = Response.json({}, { status: 402 });
        const t = await run({ seed, replies: [mother(), denied] }, body('words', 1));
        expect(t.status).toBe(200);
        expect(t.body.changes.senses).toHaveLength(1);
    });

    test('known words of other topics are offered for linking, beyond count', async () => {
        const t = await run(
            {
                seed: single(),
                replies: [
                    words(
                        word('aunt', wordSense(['tía'])),
                        word('uncle', wordSense(['tío'])),
                        word('mother', wordSense(['madre'])),
                    ),
                ],
            },
            body('words', 1),
        );
        expect(dataOf(t.chats[0]!)).toMatchObject({ existing: [], knownElsewhere: ['mother'] });
        expect(t.body.changes.entries).toHaveLength(1);
        expect(t.body.changes.senses.map((s: any) => s.id)).toContain('s1');
    });

    const same = () => exercises(toEn('Ella es doctora.', 'She is a doctor.'));

    test('a known exercise is linked and gives a lesson to start', async () => {
        const row = exercise('x1', { hint: 'Nota propia', conceptIds: ['kx'] });
        const t = await run(
            { seed: single({ exercises: [row] }), replies: [same()] },
            body('lesson', 1),
        );
        expect(t.status).toBe(200);
        expect(t.chats).toHaveLength(1);
        expect(t.body.skippedDuplicates).toBe(1);
        expect(t.body.changes.exercises).toEqual([
            { ...row, topicIds: ['t1'], conceptIds: ['kx', 'k1'], updatedAt: NOW },
        ]);
        expect(t.body.changes.lessons).toHaveLength(1);
        expect(t.body.changes.lessons[0]).toMatchObject({
            id: t.body.lessonId,
            items: [{ itemId: 'x1' }],
        });
    });

    test('two attempts still give a single lesson', async () => {
        const seed = single({
            concepts: [concept('k1', 't1', { targetExercises: 3 })],
            exercises: [exercise('x1')],
        });
        const t = await run(
            { seed, replies: [same(), exercises(blank('He ___ tall.', 'is'))] },
            body('lesson', 2),
        );
        expect(t.store.snapshot().lessons).toHaveLength(1);
        expect(t.body.changes.lessons[0].items).toHaveLength(2);
    });

    test('a plain exercise does not count as a variation', async () => {
        const t = await run(
            { seed: single({ exercises: [exercise('x1')] }), replies: [same(), same()] },
            body('variations', 1),
        );
        expect(t.status).toBe(502);
        expect(t.store.applied).toHaveLength(0);
    });
});

describe('variations', () => {
    const correct = (itemId: string, n: number) =>
        Array.from({ length: n }, (_, i) =>
            review(`${itemId}-${i}`, {
                itemId,
                verdict: 'correct',
                reviewedAt: NOW - (n - i) * 86_400_000,
            }),
        );
    const seed: Partial<Changes> = {
        topics: [topic('t1', 'Familia', 'familia'), topic('t2', 'Verbo to be', 'verbo-to-be')],
        concepts: [
            concept('k1', 't1', { label: 'Padres' }),
            concept('k2', 't1', { label: 'Tíos' }),
            concept('b1', 't2', { label: 'Negaciones' }),
            concept('b2', 't2', { label: 'Preguntas' }),
        ],
        exercises: [
            exercise('x1', { topicIds: ['t1'], conceptIds: ['k1'] }),
            exercise('x2', { prompt: 'No es.', topicIds: ['t2'], conceptIds: ['b1'] }),
        ],
        entries: [entry('e1', 'mother'), entry('e2', 'aunt'), entry('e3', 'ancestor')],
        senses: [
            sense('s1', 'e1', { translations: ['madre'] }),
            sense('s2', 'e2', { translations: ['tía'] }),
            sense('s3', 'e3', { translations: ['antepasado'], difficulty: 'hard' }),
        ],
        reviews: [
            ...correct('x1', 12),
            ...correct('x2', 12),
            review('rs1', {
                itemType: 'sense',
                itemId: 's1',
                direction: 'en_es',
                verdict: 'correct',
            }),
            review('rs3', {
                itemType: 'sense',
                itemId: 's3',
                direction: 'en_es',
                verdict: 'correct',
            }),
        ],
    };

    test('combines mastered concepts across topics with known vocabulary', async () => {
        const t = await run(
            {
                seed,
                replies: [
                    (call) => {
                        const data = dataOf(call);
                        const source = data.sources.find(
                            (s: any) => s.prompt === 'Ella es doctora.',
                        );
                        return exercises(
                            toEn('Mi madre no es doctora.', 'My mother is not a doctor.', {
                                concepts: ['c1', 'c2'],
                                senses: ['s1'],
                                variationOf: source.alias,
                            }),
                        );
                    },
                ],
            },
            body('variations', 1),
        );
        const data = dataOf(t.chats[0]!);
        expect(data.topicConcepts).toEqual([{ alias: 'c1', label: 'Padres' }]);
        expect(data.masteredConcepts).toEqual([{ alias: 'c2', label: 'Negaciones' }]);
        expect(data.vocabulary.map((v: any) => v.english)).toEqual(['mother']);
        const { changes, lessonId } = t.body;
        expect(changes.exercises[0]).toMatchObject({
            isVariation: true,
            conceptIds: ['k1', 'b1'],
            topicIds: ['t1', 't2'],
            senseIds: ['s1'],
        });
        expect(changes.edges).toHaveLength(1);
        expect(changes.edges[0]).toMatchObject({
            relation: 'variation_of',
            fromType: 'exercise',
            fromId: changes.exercises[0].id,
            toType: 'exercise',
            toId: 'x1',
        });
        expect(changes.lessons[0].id).toBe(lessonId);
    });

    test('nothing mastered: uses the concepts of the topic at that level', async () => {
        const t = await run(
            {
                seed: { ...seed, reviews: [] },
                replies: [
                    exercises(toEn('Mi tía es alta.', 'My aunt is tall.', { variationOf: 'x9' })),
                ],
            },
            body('variations', 1),
        );
        const data = dataOf(t.chats[0]!);
        expect(data.topicConcepts.map((c: any) => c.label)).toEqual(['Padres', 'Tíos']);
        expect(data.masteredConcepts).toEqual([]);
        expect(t.body.changes.edges).toEqual([]);
    });
});

test('instructions reach the model as a preference', async () => {
    const t = await run(
        {
            seed: baseSeed(),
            replies: [
                exercises(
                    toEn('Ella es doctora.', 'She is a doctor.'),
                    blank('I ___ tired.', 'am'),
                ),
            ],
        },
        body('lesson', 2, { instructions: 'En un hospital' }),
    );
    expect(dataOf(t.chats[0]!).preference).toBe('En un hospital');
});
