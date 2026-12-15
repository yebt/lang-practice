import { describe, expect, test } from 'bun:test';
import type { Exercise, Sense } from '@lp/contracts';
import { buildQuestion, grade } from '../src';
import { enEs, entry, esEn, exercise, exerciseRef, knowledge, sense } from './fixtures';

const gradeSense = (
    answer: string,
    english: string,
    translations: string[],
    direction: 'en_es' | 'es_en',
    over: Partial<Sense> = {},
    known: [string, string][] = [],
) => {
    const k = knowledge({
        entries: [entry(english), ...known.map(([en]) => entry(en))],
        senses: [
            sense('s', english, translations, over),
            ...known.map(([en, es]) => sense(`known-${en}`, en, [es])),
        ],
    });
    return grade(answer, buildQuestion(direction === 'en_es' ? enEs('s') : esEn('s'), k)!).verdict;
};
const gradeExercise = (answer: string, over: Partial<Exercise>) =>
    grade(answer, buildQuestion(exerciseRef('e'), knowledge({ exercises: [exercise('e', over)] }))!)
        .verdict;

const verb = { partOfSpeech: 'verb' } as const;

describe('vocabulary', () => {
    test.each([
        ['LLAMADA'],
        ['  la   llamada. '],
        ['una llamada'],
        ['teléfono'],
        ['telefono'],
        ['El Teléfono'],
    ])('accepts %p as a Spanish noun', (answer) => {
        expect(gradeSense(answer, 'call', ['llamada', 'teléfono'], 'en_es')).toBe('correct');
    });

    test('accepts Spanish typed without ñ', () => {
        expect(gradeSense('nino', 'boy', ['niño'], 'en_es')).toBe('correct');
    });

    test('accepts English articles whether typed or stored', () => {
        expect(gradeSense('the house', 'house', ['casa'], 'es_en')).toBe('correct');
        expect(gradeSense('house', 'a house', ['casa'], 'es_en')).toBe('correct');
    });

    test('a leading "to" is optional for verbs only', () => {
        expect(gradeSense('to call', 'call', ['llamar'], 'es_en', verb)).toBe('correct');
        expect(gradeSense('call', 'to call', ['llamar'], 'es_en', verb)).toBe('correct');
        expect(gradeSense('to call', 'call', ['llamada'], 'es_en')).toBe('wrong');
    });

    test('an entry that is itself an article still has to be answered', () => {
        const determiner = { partOfSpeech: 'determiner' } as const;
        expect(gradeSense('the', 'the', ['el', 'la'], 'es_en', determiner)).toBe('correct');
        expect(gradeSense('a', 'the', ['el', 'la'], 'es_en', determiner)).toBe('wrong');
    });

    test('parentheses in a translation are optional', () => {
        expect(gradeSense('llamar', 'call', ['llamar (por teléfono)'], 'en_es', verb)).toBe(
            'correct',
        );
        expect(gradeSense('llamarse', 'be called', ['llamar(se)'], 'en_es', verb)).toBe('correct');
    });

    test.each(['', '   ', '?!'])('empty answer %p is wrong', (answer) => {
        expect(gradeSense(answer, 'call', ['llamada'], 'en_es')).toBe('wrong');
    });

    test.each([['hause'], ['huose'], ['houses'], ['hose'], ['the huose']])(
        'one typo (%p) is almost',
        (answer) => {
            expect(gradeSense(answer, 'house', ['casa'], 'es_en')).toBe('almost');
        },
    );

    test('two typos, or one in a short word, are wrong', () => {
        expect(gradeSense('hauze', 'house', ['casa'], 'es_en')).toBe('wrong');
        expect(gradeSense('cell', 'call', ['llamada'], 'es_en')).toBe('wrong');
        expect(gradeSense('take care off', 'take care of', ['cuidar'], 'es_en')).toBe('wrong');
    });

    test('tolerates one typo in the long word of a phrase, or a missing space', () => {
        expect(gradeSense('make a mistke', 'make a mistake', ['errar'], 'es_en')).toBe('almost');
        expect(gradeSense('icecream', 'ice cream', ['helado'], 'es_en')).toBe('almost');
    });

    test('a typo that spells another known word is wrong', () => {
        const known: [string, string][] = [['quite', 'bastante']];
        expect(gradeSense('quite', 'quiet', ['callado'], 'es_en')).toBe('almost');
        expect(gradeSense('quite', 'quiet', ['callado'], 'es_en', {}, known)).toBe('wrong');
        expect(
            gradeSense('caballo', 'hair', ['cabello'], 'en_es', {}, [['horse', 'caballo']]),
        ).toBe('wrong');
    });

    test('a missing space that spells another known word is wrong', () => {
        const known: [string, string][] = [['everyday', 'cotidiano']];
        expect(gradeSense('everyday', 'every day', ['cada día'], 'es_en')).toBe('almost');
        expect(gradeSense('everyday', 'every day', ['cada día'], 'es_en', {}, known)).toBe('wrong');
    });

    test('reports every expected answer', () => {
        const k = knowledge({
            entries: [entry('call')],
            senses: [sense('s', 'call', ['llamar', 'telefonear'], verb)],
        });
        expect(grade('x', buildQuestion(enEs('s'), k)!).expected).toEqual(['llamar', 'telefonear']);
    });
});

describe('exercises', () => {
    const sentence = (answer: string, ...answers: string[]) =>
        gradeExercise(answer, { type: 'translate_to_en', answers });

    test.each([
        ['She is not here', "She isn't here."],
        ["She's not here", "She isn't here."],
        ['she isn’t here', 'She is not here'],
        ['I am tired', "I'm tired"],
        ["it's raining", 'It is raining'],
        ["John's finished", 'John has finished'],
        ["John's finished", 'John is finished'],
        ["the dog's barking", 'The dog is barking'],
        ['I can not swim', "I can't swim"],
    ])('%p answers %p', (answer, expected) => {
        expect(sentence(answer, expected)).toBe('correct');
    });

    test('a contraction does not excuse the wrong auxiliary', () => {
        expect(sentence('he has happy', "he's happy")).toBe('wrong');
        expect(sentence('he is been here', "he's been here")).toBe('wrong');
    });

    test('grammar words, articles and typos count', () => {
        expect(gradeExercise('are', { answers: ['is'] })).toBe('wrong');
        expect(sentence('She is teacher', 'She is a teacher')).toBe('wrong');
        expect(sentence('Dog is barking', 'The dog is barking')).toBe('wrong');
        expect(sentence('I want go', 'I want to go')).toBe('wrong');
        expect(gradeExercise('worked', { answers: ['works'] })).toBe('wrong');
        expect(gradeExercise('watchs', { answers: ['watches'] })).toBe('wrong');
    });

    test('multiple choice compares the chosen option literally', () => {
        const choose = (answer: string, answers = ["it's"]) =>
            gradeExercise(answer, {
                type: 'multiple_choice',
                answers,
                options: ["it's", 'it is', 'its'],
            });
        expect(choose("it's")).toBe('correct');
        expect(choose('it is')).toBe('wrong');
        expect(choose('its')).toBe('wrong');
        expect(choose("it's", ["It's "])).toBe('correct');
    });
});
