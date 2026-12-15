import { describe, expect, test } from 'bun:test';
import { checkExercise, inspectExercise } from '../src';

const base = { hint: null, options: null };
const check = (raw: any) => checkExercise({ ...base, ...raw }, () => 0);
const toEn = (prompt: string, answers: string[], over = {}) =>
    check({ type: 'translate_to_en', prompt, answers, ...over });
const blank = (prompt: string, answers = ['is']) => check({ type: 'fill_blank', prompt, answers });
const choice = (options: string[], answers: string[]) =>
    check({ type: 'multiple_choice', prompt: 'She ___ a doctor.', options, answers });

describe('translations', () => {
    test('keeps contracted and full forms', () => {
        expect(toEn('Ella es doctora.', ["She's a doctor.", 'She is a doctor.'])).toMatchObject({
            prompt: 'Ella es doctora.',
            answers: ["She's a doctor.", 'She is a doctor.'],
            options: null,
        });
    });

    test('removes an instruction glued to the sentence', () => {
        expect(toEn('Traduce al inglés: "Ella es doctora."', ['She is a doctor.'])?.prompt).toBe(
            'Ella es doctora.',
        );
    });

    test('rejects the wrong languages', () => {
        expect(toEn('She is a doctor.', ['Ella es doctora.'])).toBeNull();
        expect(toEn('Ella es doctora.', ['Ella es una doctora.'])).toBeNull();
        expect(
            check({
                type: 'translate_to_es',
                prompt: 'Ella es doctora.',
                answers: ['She is a doctor.'],
            }),
        ).toBeNull();
        expect(
            check({
                type: 'translate_to_es',
                prompt: 'She is a doctor.',
                answers: ['Ella es doctora.'],
            }),
        ).not.toBeNull();
    });

    test('words that exist in both languages do not mislead', () => {
        expect(toEn('Has comido bien.', ['You have eaten well.'])).not.toBeNull();
    });

    test('rejects a prompt that contains an answer', () => {
        expect(toEn('¿Cómo se dice "she is tall"?', ['She is tall'])).toBeNull();
    });

    test('discards a hint that gives the answer away', () => {
        const hint = 'Usa "she is a doctor"';
        expect(toEn('Ella es doctora.', ['She is a doctor.'], { hint })?.hint).toBeNull();
    });
});

describe('fill_blank', () => {
    test.each(['She is a doctor.', '___ is ___ doctor.'])('rejects %p', (prompt) => {
        expect(blank(prompt)).toBeNull();
    });

    test('accepts one gap of any length and normalizes it', () => {
        expect(blank('She _____ a doctor.')?.prompt).toBe('She ___ a doctor.');
    });

    test('rejects blank answers', () => {
        expect(blank('She ___ a doctor.', [' '])).toBeNull();
    });
});

describe('multiple_choice', () => {
    test('needs three or four distinct options', () => {
        expect(choice(['is', 'are'], ['is'])).toBeNull();
        expect(choice(['is', 'are', 'am', 'be', 'been'], ['is'])).toBeNull();
        expect(choice(['is', 'IS ', 'are'], ['is'])).toBeNull();
        expect(choice(['is', 'are', 'am'], ['is'])).not.toBeNull();
    });

    test('needs exactly one accepted option', () => {
        expect(choice(['are', 'am', 'be'], ['is'])).toBeNull();
        expect(choice(['is', "'s", 'are'], ['is', "'s"])).toBeNull();
    });

    test('the accepted answer is the option itself', () => {
        expect(choice(['is', 'are', 'am'], ['Is', 'is being'])?.answers).toEqual(['is']);
    });

    test('shuffles the options without losing any', () => {
        const options = choice(['is', 'are', 'am'], ['is'])!.options!;
        expect(options).not.toEqual(['is', 'are', 'am']);
        expect([...options].sort()).toEqual(['am', 'are', 'is']);
    });
});

test('says why an exercise is rejected', () => {
    const issueOf = (raw: object) => inspectExercise({ ...base, ...raw } as never, () => 0).issue;
    expect(
        issueOf({ type: 'translate_to_en', prompt: 'She is tall.', answers: ['Es alta.'] }),
    ).toBe('language');
    expect(issueOf({ type: 'fill_blank', prompt: '___ is ___ doctor.', answers: ['She'] })).toBe(
        'gaps',
    );
    expect(issueOf({ type: 'fill_blank', prompt: 'She ___ a doctor.', answers: [' '] })).toBe(
        'answers',
    );
    expect(
        issueOf({ type: 'translate_to_en', prompt: 'Di "she is tall".', answers: ['She is tall'] }),
    ).toBe('answer_in_prompt');
    expect(
        issueOf({
            type: 'multiple_choice',
            prompt: 'She ___ a doctor.',
            options: ['is', 'are'],
            answers: ['is'],
        }),
    ).toBe('options');
    expect(
        issueOf({ type: 'fill_blank', prompt: 'She ___ a doctor.', answers: ['is'] }),
    ).toBeNull();
});
