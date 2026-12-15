import { describe, expect, test } from 'bun:test';
import {
    changesSchema,
    emptyChanges,
    type Changes,
    type Concept,
    type Exercise,
} from '@lp/contracts';
import { computeCoverage } from '@lp/engine';
import { checkImport } from '../src/lib/import/check';
import { planImport, undoImport } from '../src/lib/import/plan';
import { MAX_IMPORT_CHARS, readImport } from '../src/lib/import/read';
import { entry, sense, topic } from './fixtures';

const know = (over: Partial<Changes> = {}): Changes => ({ ...emptyChanges(), ...over });
const NOW = 5;

function prepare(text: string, fallbackTopic = '') {
    const read = readImport(text, fallbackTopic);
    if (!read.ok) throw new Error(`not readable: ${read.problem}`);
    return checkImport(read, () => 0);
}
/** The plan of everything, checked against what storage accepts. */
function plan(text: string, k = know(), skipped: string[] = [], fallbackTopic = '') {
    const result = planImport(prepare(text, fallbackTopic), k, new Set(skipped), NOW);
    changesSchema.partial().parse(result.changes);
    return result;
}
const merge = (k: Changes, changes: Partial<Changes>): Changes => {
    const merged = know();
    for (const table of Object.keys(merged) as (keyof Changes)[]) {
        const rows = new Map<string, { id: string }>(k[table].map((row) => [row.id, row]));
        for (const row of changes[table] ?? []) rows.set(row.id, row);
        (merged[table] as { id: string }[]) = [...rows.values()];
    }
    return merged;
};
const problemOf = (text: string) => {
    const read = readImport(text);
    return read.ok ? null : read.problem;
};

const toEn = {
    type: 'translate_to_en',
    prompt: 'Ella es doctora.',
    answers: ['She is a doctor.', "She's a doctor."],
    concepts: ['Afirmaciones'],
};
const blank = { type: 'fill_blank', prompt: 'They ___ at home.', answers: ['are'] };
const choice = {
    type: 'multiple_choice',
    prompt: 'I ___ a student.',
    answers: ['am'],
    options: ['am', 'is', 'are'],
};
const file = (topics: unknown[]) =>
    JSON.stringify({ format: 'cuaderno-ingles', version: 1, topics });
const TO_BE = file([
    {
        name: 'Verbo "to be"',
        concepts: [{ label: 'Afirmaciones', difficulty: 'easy' }],
        words: [
            {
                english: 'doctor',
                concepts: ['Afirmaciones'],
                senses: [{ partOfSpeech: 'noun', translations: ['doctor'], difficulty: 'easy' }],
            },
        ],
        lessons: [
            { title: 'Presente', difficulty: 'easy', exercises: [toEn, blank] },
            { title: 'Elegir', difficulty: 'medium', exercises: [choice] },
        ],
    },
]);

describe('reading what a chat model answers', () => {
    test('finds the JSON inside a code fence with an introduction and a goodbye', () => {
        const answer = `¡Claro! Aquí tienes el contenido:\n\n\`\`\`json\n${TO_BE}\n\`\`\`\n\n¿Quieres más {ejemplos}?`;
        const read = readImport(answer);
        expect(read).toMatchObject({ ok: true, source: 'ai', topics: [{ name: 'Verbo "to be"' }] });
    });

    test('accepts trailing commas and CRLF line ends', () => {
        const text =
            '{\r\n "topics": [ { "name": "Casa", "words": [\r\n {"english": "door", "senses": [{"translations": ["puerta",],},],},\r\n ], }, ],\r\n}';
        expect(plan(text).counts).toMatchObject({ topics: 1, words: 1 });
    });

    test('accepts typographic quotes when they are the only delimiters', () => {
        const text =
            '{“topics”: [{“name”: “Casa”, “words”: [{“english”: “door”, “senses”: [{“translations”: [“puerta”]}]}]}]}';
        expect(plan(text).counts.words).toBe(1);
    });

    test('a comma inside a text is not taken for a trailing comma', () => {
        const text = file([
            { name: 'Casa', lessons: [{ exercises: [{ ...blank, hint: 'Mira: ,] y ,}' }] }] },
        ]);
        const loose = `${text.slice(0, -1)},}`;
        expect(plan(loose).changes.exercises![0]!.hint).toBe('Mira: ,] y ,}');
    });

    test('missing format and version, and a single topic without the envelope', () => {
        const text =
            '{"name": "Casa", "words": [{"english": "door", "senses": [{"translations": "puerta"}]}]}';
        const { changes } = plan(text);
        expect(changes.topics).toMatchObject([{ name: 'Casa', slug: 'casa' }]);
        expect(changes.senses).toMatchObject([
            { translations: ['puerta'], partOfSpeech: 'other', difficulty: 'easy', source: 'ai' },
        ]);
    });

    test('Spanish names for levels and kinds of word are understood', () => {
        const text = file([
            {
                name: 'Casa',
                concepts: [{ label: 'Partes', difficulty: 'Difícil' }],
                words: [
                    {
                        english: 'door',
                        senses: [
                            {
                                partOfSpeech: 'Sustantivo',
                                translations: ['puerta'],
                                difficulty: 'intermedio',
                            },
                        ],
                    },
                ],
            },
        ]);
        const { changes } = plan(text);
        expect(changes.concepts).toMatchObject([{ difficulty: 'hard' }]);
        expect(changes.senses).toMatchObject([{ partOfSpeech: 'noun', difficulty: 'medium' }]);
    });

    test.each([
        ['', 'empty'],
        ['  \n\t ', 'empty'],
        [TO_BE.slice(0, TO_BE.length - 40), 'cut_off'],
        ['```json\n{"topics": [{"name": "Casa", "words": [{"english": "do', 'cut_off'],
        ['{"topics": [{"name": "Casa" "words": []}]}', 'not_json'],
        ['Lo siento, no puedo ayudarte con eso.', 'no_content'],
        ['{"saludo": "hola"}', 'no_content'],
        [file([]), 'no_content'],
        ['{"format": "cuaderno-ingles", "version": 2, "topics": []}', 'newer_version'],
        ['x'.repeat(MAX_IMPORT_CHARS + 1), 'too_large'],
    ])('%p is reported as %p', (text, problem) => {
        expect(problemOf(text)).toBe(problem as never);
    });

    test('keys that exist on every object change nothing', () => {
        const text =
            '{"__proto__": {"polluted": true}, "constructor": {"prototype": {"polluted": true}}, "topics": [{"name": "Casa", "__proto__": {"words": [1]}, "words": [{"english": "__proto__", "senses": [{"partOfSpeech": "constructor", "translations": ["toString"], "difficulty": "hasOwnProperty"}]}, {"english": "door", "concepts": ["__proto__", "constructor"], "senses": [{"partOfSpeech": "__proto__", "translations": ["puerta"]}]}]}]}';
        const result = plan(text);
        expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
        expect(result.changes.senses).toMatchObject([{ partOfSpeech: 'other' }]);
        expect(result.topics[0]!.rejected).toHaveLength(1);
        expect(result.changes.concepts!.map((row) => row.label)).toEqual([
            '__proto__',
            'constructor',
        ]);
    });

    test('markup is kept as plain text', () => {
        const english = '<img src=x onerror=alert(1)>';
        const text = file([
            {
                name: '<script>alert(1)</script>',
                words: [{ english, senses: [{ translations: ['<b>imagen</b>'] }] }],
            },
        ]);
        const { changes } = plan(text);
        expect(changes.topics![0]!.name).toBe('<script>alert(1)</script>');
        expect(changes.entries![0]!.english).toBe(english);
    });
});

describe('a plain list of words', () => {
    const LIST = [
        '- apple = manzana',
        '2. to run = correr, trotar',
        'call\tllamada\tsustantivo',
        'call = llamar (verbo)',
        'ice cream; helado; nieve',
        'book - libro',
        'cheap: barato [adj]',
        '',
        'esto no es una palabra',
        'a = b = c',
        '= sola',
    ].join('\n');

    test('reads each separator and the part of speech at the end', () => {
        const result = plan(LIST, know(), [], 'Compras');
        const words = result.changes.entries!.map((row) => [row.english, row.kind]);
        expect(words).toEqual([
            ['apple', 'word'],
            ['run', 'word'],
            ['call', 'word'],
            ['ice cream', 'phrase'],
            ['book', 'word'],
            ['cheap', 'word'],
        ]);
        expect(result.changes.senses!.map((row) => [row.partOfSpeech, row.translations])).toEqual([
            ['other', ['manzana']],
            ['verb', ['correr', 'trotar']],
            ['noun', ['llamada']],
            ['verb', ['llamar']],
            ['other', ['helado', 'nieve']],
            ['other', ['libro']],
            ['adjective', ['barato']],
        ]);
        expect(result.changes.topics).toMatchObject([{ name: 'Compras' }]);
        expect(result.changes.senses!.every((row) => row.source === 'manual')).toBe(true);
        expect(result.topics[0]!.rejected.map((item) => item.text)).toEqual([
            'esto no es una palabra',
            'a = b = c',
            '= sola',
        ]);
    });

    test('without a topic the words are stored on their own', () => {
        const result = plan('apple = manzana');
        expect(result.changes.topics ?? []).toEqual([]);
        expect(result.changes.senses).toMatchObject([{ topicIds: [], conceptIds: [] }]);
    });

    test('prose is not a list', () => {
        expect(problemOf('Hola, ¿me ayudas con esto?\nGracias.')).toBe('no_content');
    });
});

describe('checking each item', () => {
    const lessonOf = (exercises: unknown[]) =>
        plan(file([{ name: 'Tema', lessons: [{ title: 'L', exercises }] }])).topics[0]!.lessons[0]!;

    test('invalid exercises are explained and do not block the valid ones', () => {
        const lesson = lessonOf([
            blank,
            { type: 'translate_to_en', prompt: 'She is a doctor.', answers: ['Ella es doctora.'] },
            { type: 'fill_blank', prompt: '___ is ___ doctor.', answers: ['She'] },
            { type: 'multiple_choice', prompt: 'I ___ here.', answers: ['am'], options: ['am'] },
            { type: 'crossword', prompt: 'x', answers: ['y'] },
            { type: 'fill_blank', prompt: 'She ___ a doctor.' },
            'no soy un ejercicio',
        ]);
        expect(lesson.added).toBe(1);
        expect(lesson.rejected.map((item) => item.reason)).toEqual([
            expect.stringContaining('idioma'),
            expect.stringContaining('un solo hueco'),
            expect.stringContaining('opciones'),
            expect.stringContaining('tipo de ejercicio'),
            expect.stringContaining('respuesta'),
            expect.stringContaining('forma esperada'),
        ]);
    });

    test('a lesson whose exercises are all invalid is not created', () => {
        const text = file([
            {
                name: 'Tema',
                lessons: [
                    { title: 'Mala', exercises: [{ ...blank, prompt: 'No gap.' }] },
                    { title: 'Buena', exercises: [blank] },
                ],
            },
        ]);
        const result = plan(text);
        expect(result.changes.lessons!.map((row) => row.title)).toEqual(['Buena']);
        expect(result.topics[0]!.lessons[0]).toMatchObject({ added: 0, key: null });
    });

    test('words without English or without a translation are explained', () => {
        const text = file([
            {
                name: 'Tema',
                words: [
                    { english: ' ', senses: [{ translations: ['x'] }] },
                    { english: 'door', senses: [{ translations: [' '] }] },
                    { english: 'window' },
                    { english: 'roof', senses: [{ translations: ['techo'], difficulty: 'épico' }] },
                    {
                        english: 'to walk',
                        senses: [{ partOfSpeech: 'verb', translations: ['caminar'] }],
                    },
                ],
            },
        ]);
        const result = plan(text);
        expect(result.changes.entries!.map((row) => row.english)).toEqual(['walk']);
        expect(result.topics[0]!.rejected.map((item) => item.reason)).toEqual([
            expect.stringContaining('palabra en inglés'),
            expect.stringContaining('traducción'),
            expect.stringContaining('significados'),
            expect.stringContaining('nivel'),
        ]);
    });

    test('texts over the limits are reported, never stored', () => {
        const long = 'a'.repeat(501);
        const text = file([
            {
                name: 'Tema',
                words: [{ english: long, senses: [{ translations: ['x'] }] }],
                lessons: [{ exercises: [{ ...blank, answers: [long] }, blank] }],
            },
        ]);
        const result = plan(text);
        expect(result.counts).toMatchObject({ words: 0, exercises: 1 });
        expect(result.topics[0]!.rejected).toHaveLength(1);
        expect(result.topics[0]!.lessons[0]!.rejected).toHaveLength(1);
    });
});

describe('planning the rows', () => {
    test('creates the topic, its concepts, words, exercises and ready lessons', () => {
        const { changes, counts, lessons } = plan(TO_BE);
        expect(counts).toEqual({ topics: 1, words: 1, senses: 1, exercises: 3, lessons: 2 });
        const [stored] = changes.topics!;
        expect(stored).toMatchObject({ name: 'Verbo "to be"', slug: 'verbo-to-be' });
        const [concept] = changes.concepts!;
        expect(concept).toMatchObject({ topicId: stored!.id, label: 'Afirmaciones' });
        expect(changes.senses).toMatchObject([
            { topicIds: [stored!.id], conceptIds: [concept!.id], source: 'ai' },
        ]);
        const byPrompt = new Map(changes.exercises!.map((row) => [row.prompt, row]));
        expect(byPrompt.get(toEn.prompt)).toMatchObject({
            difficulty: 'easy',
            topicIds: [stored!.id],
            conceptIds: [concept!.id],
            senseIds: [],
            isVariation: false,
            source: 'ai',
            options: null,
        });
        expect(byPrompt.get(choice.prompt)).toMatchObject({
            difficulty: 'medium',
            answers: ['am'],
        });
        expect(changes.lessons).toMatchObject([
            { title: 'Presente', mode: 'topic', topicId: stored!.id, completedAt: null },
            { title: 'Elegir' },
        ]);
        expect(changes.lessons![0]!.items).toEqual(
            [toEn.prompt, blank.prompt].map((prompt) => ({
                itemType: 'exercise',
                itemId: byPrompt.get(prompt)!.id,
                direction: 'none',
            })),
        );
        expect(lessons.map((lesson) => lesson.id)).toEqual(changes.lessons!.map((row) => row.id));
    });

    test('new concepts get targets that the imported content can be measured against', () => {
        const text = file([
            {
                name: 'Tema',
                concepts: [
                    { label: 'Con ejercicios', difficulty: 'easy' },
                    { label: 'Con palabras', difficulty: 'easy' },
                    { label: 'Sin nada', difficulty: 'hard' },
                ],
                words: ['door', 'roof'].map((english) => ({
                    english,
                    concepts: ['Con palabras'],
                    senses: [{ translations: [`es-${english}`] }],
                })),
                lessons: [
                    { exercises: [{ ...blank, concepts: ['con ejercicios', 'No declarado'] }] },
                ],
            },
        ]);
        const { changes } = plan(text);
        const targets = changes.concepts!.map((row: Concept) => [
            row.label,
            row.difficulty,
            row.targetWords,
            row.targetExercises,
        ]);
        expect(targets).toEqual([
            ['Con ejercicios', 'easy', 0, 3],
            ['Con palabras', 'easy', 2, 0],
            ['Sin nada', 'hard', 0, 3],
            ['No declarado', 'easy', 0, 3],
        ]);
        const k = merge(know(), changes);
        const levels = (kind: 'words' | 'lesson') =>
            computeCoverage(changes.topics![0]!.id, kind, k).levels.map((level) => level.ratio);
        expect(levels('words')).toEqual([1, 1, 1]);
        expect(levels('lesson')[0]).toBeCloseTo(1 / 3);
        expect(levels('lesson')[2]).toBe(0);
    });

    test('reuses the topic by slug and its concepts by label, leaving their targets alone', () => {
        const stored = topic('t1', 'Verbo To Be', 'verbo-to-be');
        const concept: Concept = {
            ...stored,
            id: 'c1',
            topicId: 't1',
            label: 'afirmaciones',
            difficulty: 'easy',
            targetWords: 1,
            targetExercises: 9,
        };
        const { changes, topics } = plan(TO_BE, know({ topics: [stored], concepts: [concept] }));
        expect(changes.topics ?? []).toEqual([]);
        expect(changes.concepts ?? []).toEqual([]);
        expect(topics[0]).toMatchObject({ isNew: false, name: 'Verbo To Be' });
        expect(changes.exercises!.every((row) => row.topicIds[0] === 't1')).toBe(true);
        expect(changes.senses).toMatchObject([{ conceptIds: ['c1'] }]);
    });

    test('a known word gets the new meaning; a repeated meaning is only linked', () => {
        const k = know({
            entries: [entry('e1', 'Call')],
            senses: [sense('s1', 'e1', { conceptIds: ['old'] })],
        });
        const text = file([
            {
                name: 'Teléfono',
                words: [
                    {
                        english: 'call',
                        senses: [
                            { partOfSpeech: 'noun', translations: ['Llamada', 'aviso'] },
                            { partOfSpeech: 'verb', translations: ['llamar'] },
                        ],
                    },
                ],
            },
        ]);
        const result = plan(text, k);
        const topicId = result.changes.topics![0]!.id;
        expect(result.changes.entries ?? []).toEqual([]);
        expect(result.changes.senses).toMatchObject([
            { id: 's1', translations: ['llamada'], topicIds: [topicId], conceptIds: ['old'] },
            { entryId: 'e1', partOfSpeech: 'verb', translations: ['llamar'] },
        ]);
        expect(result.counts).toMatchObject({ words: 0, senses: 1 });
        expect(result.topics[0]!.words).toMatchObject({ added: [{ english: 'call' }], known: [] });
    });

    test('words repeated in the same text are stored once', () => {
        const text = ['door = puerta', 'Door = puerta, portón', 'door = puerta (sustantivo)'];
        const result = plan(text.join('\n'));
        expect(result.changes.entries).toHaveLength(1);
        expect(result.changes.senses!.map((row) => row.partOfSpeech)).toEqual(['other', 'noun']);
    });

    test('importing the same text again adds nothing', () => {
        const first = plan(TO_BE);
        const again = plan(TO_BE, merge(know(), first.changes));
        expect(again.changes).toEqual({});
        expect(again.counts).toEqual({ topics: 0, words: 0, senses: 0, exercises: 0, lessons: 0 });
        expect(again.topics[0]!.words).toMatchObject({ added: [], known: ['doctor'] });
        expect(again.topics[0]!.lessons.map((lesson) => [lesson.added, lesson.known])).toEqual([
            [0, 2],
            [0, 1],
        ]);
    });

    test('a lesson keeps the exercises the learner already had, and links them to the topic', () => {
        const stored: Exercise = {
            ...topic('x1', 'x'),
            type: 'fill_blank',
            prompt: 'They ___ at home.',
            hint: null,
            answers: ['are'],
            options: null,
            difficulty: 'easy',
            topicIds: ['other'],
            conceptIds: [],
            senseIds: [],
            isVariation: false,
            source: 'manual',
        } as Exercise;
        const result = plan(TO_BE, know({ exercises: [stored] }));
        const updated = result.changes.exercises!.find((row) => row.id === 'x1')!;
        expect(updated.topicIds).toEqual(['other', result.changes.topics![0]!.id]);
        expect(result.changes.lessons![0]!.items.map((item) => item.itemId)).toContain('x1');
        expect(result.topics[0]!.lessons[0]).toMatchObject({ added: 1, known: 1 });
    });

    test('leaving out a lesson, the words or a whole topic', () => {
        const all = plan(TO_BE);
        const [first] = all.topics;
        const keys = { words: first!.words!.key, lesson: first!.lessons[1]!.key! };
        expect(plan(TO_BE, know(), [keys.lesson]).counts).toMatchObject({
            words: 1,
            lessons: 1,
            exercises: 2,
        });
        expect(plan(TO_BE, know(), [keys.words]).counts).toMatchObject({ words: 0, lessons: 2 });
        expect(plan(TO_BE, know(), [first!.key]).changes).toEqual({});
    });

    test('a long lesson is split so that each part fits', () => {
        const exercises = Array.from({ length: 130 }, (_, i) => ({
            type: 'fill_blank',
            prompt: `Number ${i} ___ here.`,
            answers: ['is'],
        }));
        const { changes, topics } = plan(
            file([{ name: 'Tema', lessons: [{ title: 'Larga', exercises }] }]),
        );
        expect(changes.lessons!.map((row) => [row.title, row.items.length])).toEqual([
            ['Larga (1 de 2)', 100],
            ['Larga (2 de 2)', 30],
        ]);
        expect(topics[0]!.lessons[0]!.added).toBe(130);
    });

    test('200 words are read and stored in one go', () => {
        const lines = Array.from({ length: 200 }, (_, i) => `word${i} = palabra${i}`);
        const result = plan(lines.join('\n'), know(), [], 'Muchas');
        expect(result.counts).toMatchObject({ topics: 1, words: 200, senses: 200 });
    });

    test('content beyond the limits is left out with a note', () => {
        const lines = Array.from({ length: 2100 }, (_, i) => `word${i} = palabra${i}`);
        const result = plan(lines.join('\n'));
        expect(result.counts.words).toBe(500);
        expect(result.topics[0]!.notes.join(' ')).toContain('500');
    });

    test('lessons without a topic are not imported', () => {
        const result = plan(JSON.stringify({ lessons: [{ exercises: [blank] }] }));
        expect(result.changes).toEqual({});
        expect(result.topics[0]!.notes.join(' ')).toContain('tema');
        const named = plan(
            JSON.stringify({ lessons: [{ exercises: [blank] }] }),
            know(),
            [],
            'Casa',
        );
        expect(named.changes.lessons).toMatchObject([{ title: 'Casa (fácil)' }]);
    });

    test('undo deletes what was created and restores what was changed', () => {
        const before = sense('s1', 'e1');
        const k = know({ entries: [entry('e1', 'doctor')], senses: [before] });
        const done = plan(
            file([
                {
                    name: 'Tema',
                    words: [
                        {
                            english: 'doctor',
                            senses: [
                                { partOfSpeech: 'noun', translations: ['llamada'] },
                                { partOfSpeech: 'verb', translations: ['curar'] },
                            ],
                        },
                    ],
                },
            ]),
            k,
        );
        const undo = undoImport(done, 9);
        changesSchema.partial().parse(undo);
        expect(undo.topics).toMatchObject([{ deletedAt: 9 }]);
        expect(undo.senses).toEqual([before, { ...done.changes.senses![1]!, deletedAt: 9 }]);
    });
});
