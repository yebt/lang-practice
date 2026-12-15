import { describe, expect, test } from 'bun:test';
import type { ItemRef, Sense } from '@lp/contracts';
import { buildQuestion, grade, type Knowledge } from '../src';
import { enEs, entry, esEn, exercise, exerciseRef, knowledge, sense } from './fixtures';

const verb = { partOfSpeech: 'verb' } as const;
const words = (entries: string[], senses: Sense[]) =>
    knowledge({ entries: entries.map((english) => entry(english)), senses });
const answerTo = (ref: ItemRef, k: Knowledge, answer: string) =>
    grade(answer, buildQuestion(ref, k)!);

const gaslight = words(
    ['gaslight'],
    [
        sense('noun', 'gaslight', ['manipulación psicológica', 'gaslighting']),
        sense('verb', 'gaslight', ['manipular psicológicamente', 'hacer luz de gas'], verb),
    ],
);
const call = words(
    ['call'],
    [sense('noun', 'call', ['llamada']), sense('verb', 'call', ['llamar', 'telefonear'], verb)],
);

describe('an answer with another part of speech', () => {
    test('is reported with the name of that part of speech', () => {
        const result = answerTo(enEs('noun'), gaslight, 'manipular psicologicamente');
        expect(result.otherUse).toEqual({ label: 'verbo' });
        expect(result.expected).toEqual(['manipulación psicológica', 'gaslighting']);
    });

    test('is reported in both directions between noun and verb', () => {
        expect(answerTo(enEs('noun'), call, 'Llamar').otherUse).toEqual({ label: 'verbo' });
        expect(answerTo(enEs('verb'), call, 'llamada').otherUse).toEqual({ label: 'sustantivo' });
    });

    test('follows the article rules of the sense it belongs to', () => {
        expect(answerTo(enEs('verb'), call, 'la llamada').otherUse).toEqual({
            label: 'sustantivo',
        });
        expect(answerTo(enEs('noun'), call, 'el llamar').otherUse).toBeNull();
    });

    test('is found when asking in English too, with or without "to"', () => {
        const power = words(
            ['power', 'can'],
            [sense('noun', 'power', ['el poder']), sense('verb', 'can', ['poder'], verb)],
        );
        for (const answer of ['can', 'to can'])
            expect(answerTo(esEn('noun'), power, answer).otherUse).toEqual({ label: 'verbo' });
        for (const answer of ['power', 'the power'])
            expect(answerTo(esEn('verb'), power, answer).otherUse).toEqual({
                label: 'sustantivo',
            });
    });

    test('is reported even when it looks like a typo of the asked one', () => {
        const visit = words(
            ['visit'],
            [sense('noun', 'visit', ['visita']), sense('verb', 'visit', ['visitar(se)'], verb)],
        );
        expect(answerTo(enEs('noun'), visit, 'visitar').otherUse).toEqual({ label: 'verbo' });
    });
});

describe('an answer with another meaning of the same part of speech', () => {
    const bank = (definition: string | null) =>
        words(
            ['bank'],
            [
                sense('money', 'bank', ['banco'], { definition }),
                sense('river', 'bank', ['orilla', 'ribera']),
                sense('verb', 'bank', ['ribera', 'ladear'], verb),
            ],
        );

    test('is reported without a label, since the hint tells them apart', () => {
        const k = bank('Entidad que guarda dinero');
        expect(answerTo(enEs('money'), k, 'la orilla').otherUse).toEqual({ label: null });
    });

    test('comes before another part of speech that has the same word', () => {
        const k = bank('Entidad que guarda dinero');
        expect(answerTo(enEs('money'), k, 'ribera').otherUse).toEqual({ label: null });
        expect(answerTo(enEs('money'), k, 'ladear').otherUse).toEqual({ label: 'verbo' });
    });

    test('is simply correct when there is no hint to tell them apart', () => {
        expect(answerTo(enEs('money'), bank(null), 'orilla')).toMatchObject({
            verdict: 'correct',
            otherUse: null,
        });
    });
});

describe('nothing is reported', () => {
    test('for a word that the asked sense accepts too', () => {
        const run = words(
            ['run'],
            [sense('noun', 'run', ['carrera', 'correr']), sense('verb', 'run', ['correr'], verb)],
        );
        expect(answerTo(enEs('noun'), run, 'correr')).toMatchObject({
            verdict: 'correct',
            otherUse: null,
        });
    });

    test('for a typo, an unrelated word or an empty answer', () => {
        expect(answerTo(enEs('noun'), call, 'llamadda')).toMatchObject({
            verdict: 'almost',
            otherUse: null,
        });
        // One typo away from the verb: only exact answers belong to another use.
        for (const answer of ['telefonear a', 'telefoneer', 'perro', '', '...'])
            expect(answerTo(enEs('noun'), call, answer)).toMatchObject({
                verdict: 'wrong',
                otherUse: null,
            });
    });

    test('for a deleted sense or another word', () => {
        const k = words(
            ['call', 'ring'],
            [
                sense('noun', 'call', ['llamada']),
                sense('gone', 'call', ['llamar'], { ...verb, deletedAt: 1 }),
                sense('ring', 'ring', ['sonar'], verb),
            ],
        );
        expect(answerTo(enEs('noun'), k, 'llamar').otherUse).toBeNull();
        expect(answerTo(enEs('noun'), k, 'sonar').otherUse).toBeNull();
    });

    test('for exercises', () => {
        const k = {
            ...call,
            exercises: [exercise('ex', { prompt: 'call', answers: ['llamada'] })],
        };
        expect(answerTo(exerciseRef('ex'), k, 'llamar')).toMatchObject({
            verdict: 'wrong',
            otherUse: null,
        });
    });
});
