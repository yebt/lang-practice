import { describe, expect, test } from 'bun:test';
import { emptyChanges, type Changes } from '@lp/contracts';
import {
    blankSense,
    entryToForm,
    mergeDrafts,
    planDelete,
    planSave,
    validateForm,
    type EntryForm,
    type SenseForm,
} from '../src/lib/vocabulary';
import { entry, sense, topic } from './fixtures';

const know = (over: Partial<Changes> = {}): Changes => ({ ...emptyChanges(), ...over });
const senseForm = (over: Partial<SenseForm>): SenseForm => ({ ...blankSense(), ...over });
const form = (over: Partial<EntryForm>): EntryForm => ({
    entryId: null,
    english: 'call',
    topics: '',
    senses: [senseForm({ partOfSpeech: 'noun', translations: 'llamada' })],
    ...over,
});
const withCall = know({ entries: [entry('e1', 'call')], senses: [sense('s1', 'e1')] });

describe('planSave', () => {
    test('creates an entry with several senses', () => {
        const senses = [
            senseForm({ partOfSpeech: 'noun', translations: 'llamada' }),
            senseForm({ partOfSpeech: 'verb', translations: 'llamar, telefonear, llamar' }),
        ];
        const plan = planSave(form({ senses }), know(), 5);
        expect(plan.outcome).toBe('created');
        expect(plan.changes.entries).toMatchObject([{ english: 'call', kind: 'word' }]);
        expect(plan.changes.senses!.map((s) => [s.partOfSpeech, s.translations])).toEqual([
            ['noun', ['llamada']],
            ['verb', ['llamar', 'telefonear']],
        ]);
    });

    test('an existing word gets another sense instead of a duplicate', () => {
        const senses = [senseForm({ partOfSpeech: 'verb', translations: 'llamar' })];
        const plan = planSave(form({ english: ' Call ', senses }), withCall, 5);
        expect(plan).toMatchObject({ outcome: 'extended', entryId: 'e1' });
        expect(plan.changes.entries ?? []).toEqual([]);
        expect(plan.changes.senses).toMatchObject([{ entryId: 'e1', partOfSpeech: 'verb' }]);
    });

    test('an overlapping sense absorbs the new translations', () => {
        const senses = [senseForm({ partOfSpeech: 'noun', translations: 'Llamada, visita' })];
        const plan = planSave(form({ senses }), withCall, 5);
        expect(plan.changes.senses).toMatchObject([
            { id: 's1', translations: ['llamada', 'visita'] },
        ]);
    });

    test('repeating what is already stored changes nothing', () => {
        expect(planSave(form({}), withCall, 5)).toMatchObject({
            outcome: 'unchanged',
            changes: {},
        });
    });

    test('reuses a topic by slug and creates the missing one', () => {
        const k = know({ topics: [topic('t1', 'Trabajo', 'trabajo')] });
        const plan = planSave(form({ topics: 'trabajo, Viajes' }), k, 5);
        expect(plan.changes.topics!.map((t) => t.name)).toEqual(['Viajes']);
        expect(plan.changes.senses![0]!.topicIds).toEqual(['t1', plan.changes.topics![0]!.id]);
    });

    test('drafts left unticked are not saved', () => {
        const senses = [
            senseForm({ partOfSpeech: 'noun', translations: 'llamada' }),
            senseForm({ partOfSpeech: 'verb', translations: 'llamar', isIncluded: false }),
        ];
        expect(planSave(form({ senses }), know(), 5).changes.senses).toHaveLength(1);
    });

    test('editing keeps ids and concepts, and removes the senses taken out', () => {
        const k = know({
            entries: [entry('e1', 'call')],
            senses: [
                sense('s1', 'e1', { conceptIds: ['c1'] }),
                sense('s2', 'e1', { partOfSpeech: 'verb', translations: ['llamar'] }),
            ],
        });
        const edited = entryToForm('e1', k)!;
        edited.senses = [{ ...edited.senses[0]!, translations: 'llamada, aviso' }];
        const plan = planSave(edited, k, 9);
        expect(plan.outcome).toBe('updated');
        expect(plan.changes.senses).toMatchObject([
            { id: 's1', conceptIds: ['c1'], translations: ['llamada', 'aviso'], deletedAt: null },
            { id: 's2', deletedAt: 9 },
        ]);
    });

    test('editing topics only touches the ones that changed', () => {
        const k = know({
            topics: [topic('t1', 'Trabajo', 'trabajo'), topic('t2', 'Casa', 'casa')],
            entries: [entry('e1', 'call')],
            senses: [
                sense('s1', 'e1', { topicIds: ['t1', 't2'] }),
                sense('s2', 'e1', { partOfSpeech: 'verb', topicIds: ['t2'] }),
            ],
        });
        const edited = { ...entryToForm('e1', k)!, topics: 'Casa' };
        expect(planSave(edited, k, 9).changes.senses).toMatchObject([
            { id: 's1', topicIds: ['t2'] },
        ]);
    });
});

describe('validateForm', () => {
    test('asks for English and a translation; the part of speech is optional', () => {
        const errors = validateForm(form({ english: ' ', senses: [blankSense('k1')] }), know());
        expect(Object.keys(errors).sort()).toEqual(['english', 'k1.translations']);
    });

    test('a sense saved without a part of speech is stored as other', () => {
        const senses = [senseForm({ partOfSpeech: '', translations: 'llamada' })];
        const plan = planSave(form({ senses }), know(), 5);
        expect(plan.changes.senses).toMatchObject([{ partOfSpeech: 'other' }]);
        const k = know({
            entries: [entry('e1', 'call')],
            senses: [sense('s1', 'e1', { partOfSpeech: 'other' })],
        });
        const edited = entryToForm('e1', k)!;
        expect(edited.senses[0]!.partOfSpeech).toBe('');
        expect(planSave(edited, k, 5).outcome).toBe('unchanged');
    });

    test('renaming a word to another existing one is refused', () => {
        const k = know({
            entries: [entry('e1', 'call'), entry('e2', 'ring')],
            senses: [sense('s1', 'e1'), sense('s2', 'e2')],
        });
        expect(
            validateForm({ ...entryToForm('e2', k)!, english: 'call' }, k).english,
        ).toBeDefined();
        expect(validateForm(entryToForm('e2', k)!, k)).toEqual({});
    });
});

test('AI drafts complete what was typed and never drop it', () => {
    const typed = [
        senseForm({ key: 'a', partOfSpeech: '', translations: 'llamar' }),
        senseForm({ key: 'b', partOfSpeech: 'noun', translations: 'reclamo' }),
        blankSense('c'),
    ];
    const draft = {
        definition: 'Usar el teléfono',
        exampleEn: 'Call me.',
        exampleEs: 'Llámame.',
        difficulty: 'easy' as const,
    };
    const merged = mergeDrafts(typed, [
        { ...draft, partOfSpeech: 'verb', translations: ['telefonear', 'llamar'] },
        { ...draft, partOfSpeech: 'noun', translations: ['llamada'] },
    ]);
    expect(
        merged.map((s) => [s.key === 'a' || s.key === 'b', s.partOfSpeech, s.translations]),
    ).toEqual([
        [true, 'verb', 'llamar, telefonear'],
        [true, 'noun', 'reclamo'],
        [false, 'noun', 'llamada'],
    ]);
    expect(merged[0]!.exampleEn).toBe('Call me.');
});

test('deleting marks the entry and its senses', () => {
    const { changes } = planDelete('e1', withCall, 7);
    expect(changes.entries).toMatchObject([{ id: 'e1', deletedAt: 7 }]);
    expect(changes.senses).toMatchObject([{ id: 's1', deletedAt: 7 }]);
});
