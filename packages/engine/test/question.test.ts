import { describe, expect, test } from 'bun:test';
import { buildQuestion } from '../src';
import { enEs, entry, esEn, exercise, exerciseRef, knowledge, sense } from './fixtures';

const callNoun = sense('call-n', 'call', ['llamada']);
const callVerb = sense('call-v', 'call', ['llamar', 'telefonear'], { partOfSpeech: 'verb' });
const phoneVerb = sense('phone-v', 'phone', ['telefonear', 'llamar'], { partOfSpeech: 'verb' });
const calls = knowledge({ entries: [entry('call')], senses: [callNoun, callVerb] });

describe('English to Spanish', () => {
    test('asks the English word and expects every translation', () => {
        expect(buildQuestion(enEs('call-v'), calls)).toMatchObject({
            ref: enEs('call-v'),
            prompt: 'call',
            instruction: 'Traduce al español',
            options: null,
            expected: ['llamar', 'telefonear'],
        });
    });

    test('names the part of speech when the entry has several', () => {
        expect(buildQuestion(enEs('call-n'), calls)).toMatchObject({
            label: 'sustantivo',
            hint: null,
        });
        expect(buildQuestion(enEs('call-v'), calls)?.label).toBe('verbo');
    });

    test('has no label or hint when nothing is ambiguous', () => {
        const k = knowledge({
            entries: [entry('call')],
            senses: [{ ...callNoun, definition: 'Comunicación telefónica' }],
        });
        expect(buildQuestion(enEs('call-n'), k)).toMatchObject({ label: null, hint: null });
    });

    test('ignores deleted senses when deciding ambiguity', () => {
        const k = knowledge({
            entries: [entry('call')],
            senses: [callNoun, { ...callVerb, deletedAt: 1 }],
        });
        expect(buildQuestion(enEs('call-n'), k)?.label).toBeNull();
    });

    test('sees ambiguity across duplicated entries of the same word', () => {
        const k = knowledge({
            entries: [entry('call'), entry('Call')],
            senses: [callNoun, { ...callVerb, entryId: 'entry-Call' }],
        });
        expect(buildQuestion(enEs('call-n'), k)?.label).toBe('sustantivo');
    });

    const bank = (over: object, otherOver: object = {}) =>
        knowledge({
            entries: [entry('bank')],
            senses: [
                sense('money', 'bank', ['banco'], over),
                sense('river', 'bank', ['orilla'], otherOver),
            ],
        });

    test('separates senses of one part of speech with the definition', () => {
        const k = bank({ definition: 'Entidad que guarda dinero' });
        expect(buildQuestion(enEs('money'), k)).toMatchObject({
            label: null,
            hint: 'Entidad que guarda dinero',
            expected: ['banco'],
        });
    });

    test('replaces a definition that contains the answer by the English example', () => {
        const k = bank({
            definition: 'Los bancos guardan dinero',
            exampleEn: 'The bank lent me money',
        });
        expect(buildQuestion(enEs('money'), k)?.hint).toBe('The bank lent me money');
    });

    test('accepts the other sense when nothing can tell them apart', () => {
        expect(buildQuestion(enEs('money'), bank({}))).toMatchObject({
            hint: null,
            expected: ['banco', 'orilla'],
        });
    });
});

describe('Spanish to English', () => {
    test('has no label when the Spanish text has a single part of speech', () => {
        expect(buildQuestion(esEn('call-n'), calls)).toMatchObject({
            prompt: 'llamada',
            label: null,
            instruction: 'Traduce al inglés',
            expected: ['call'],
        });
    });

    test('accepts synonyms of the same part of speech, own entry first', () => {
        const k = knowledge({
            entries: [entry('phone'), entry('call')],
            senses: [phoneVerb, callVerb],
        });
        expect(buildQuestion(esEn('call-v'), k)?.expected).toEqual(['call', 'phone']);
    });

    test('labels Spanish text shared by different parts of speech and keeps them apart', () => {
        const k = knowledge({
            entries: [entry('power'), entry('can')],
            senses: [
                sense('power', 'power', ['el poder']),
                sense('can', 'can', ['poder'], { partOfSpeech: 'verb' }),
            ],
        });
        expect(buildQuestion(esEn('power'), k)).toMatchObject({
            label: 'sustantivo',
            expected: ['power'],
        });
        expect(buildQuestion(esEn('can'), k)).toMatchObject({ label: 'verbo', expected: ['can'] });
    });

    test('does not merge texts that a parenthesis tells apart', () => {
        const k = knowledge({
            entries: [entry('bank'), entry('bench')],
            senses: [
                sense('bank', 'bank', ['banco (dinero)']),
                sense('bench', 'bench', ['banco (asiento)']),
            ],
        });
        expect(buildQuestion(esEn('bank'), k)?.expected).toEqual(['bank']);
    });
});

describe('exercises', () => {
    const ask = (over: Parameters<typeof exercise>[1]) =>
        buildQuestion(exerciseRef('ex'), knowledge({ exercises: [exercise('ex', over)] }));

    test.each([
        ['translate_to_en', 'Traduce al inglés'],
        ['translate_to_es', 'Traduce al español'],
        ['fill_blank', 'Completa el espacio en blanco'],
        ['multiple_choice', 'Elige la opción correcta'],
    ] as const)('%s is introduced as %p', (type, instruction) => {
        expect(ask({ type })).toMatchObject({ instruction, label: null });
    });

    test('offers options only for multiple choice', () => {
        const options = ['is', 'are'];
        expect(ask({ type: 'multiple_choice', options })?.options).toEqual(options);
        expect(ask({ type: 'fill_blank', options })?.options).toBeNull();
    });

    test('keeps a useful hint and drops one that contains the answer', () => {
        expect(ask({ hint: 'Verbo to be' })?.hint).toBe('Verbo to be');
        expect(ask({ hint: 'Con she se usa «is».' })?.hint).toBeNull();
        expect(ask({ hint: 'Esta historia es sencilla' })?.hint).toBe('Esta historia es sencilla');
    });
});

test('is null for items that are missing, deleted or orphaned', () => {
    const k = knowledge({
        entries: [entry('call', { deletedAt: 1 })],
        senses: [callNoun],
        exercises: [exercise('gone', { deletedAt: 1 })],
    });
    expect(buildQuestion(enEs('call-n'), k)).toBeNull();
    expect(buildQuestion(exerciseRef('gone'), k)).toBeNull();
    expect(buildQuestion(enEs('unknown'), k)).toBeNull();
});
