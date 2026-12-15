import { describe, expect, test } from 'bun:test';
import { describeExpected } from '../src/lib/expected-answers';

const sentences = ['You are at work.', "You're at work."];

describe('describeExpected', () => {
    test('words stay together on one line', () => {
        expect(describeExpected(['llamar', 'telefonear'])).toEqual({
            main: 'llamar, telefonear',
            isPlural: true,
            others: [],
        });
        expect(describeExpected(['mesa'])).toEqual({ main: 'mesa', isPlural: false, others: [] });
        expect(describeExpected(['is not', "isn't"]).main).toBe("is not, isn't");
    });

    test('with sentences, the preferred one stands alone and the others are listed', () => {
        expect(describeExpected(sentences)).toEqual({
            main: 'You are at work.',
            isPlural: false,
            others: ["You're at work."],
        });
    });

    test('long phrases and texts with commas count as sentences, punctuated or not', () => {
        expect(describeExpected(['She is at home', "She's at home"]).others).toHaveLength(1);
        expect(describeExpected(['Yes, I am', 'I am']).main).toBe('Yes, I am');
        expect(describeExpected(['¿Estás?', '¿Está?']).main).toBe('¿Estás?');
    });

    test('a correct answer is only told what else was valid', () => {
        expect(describeExpected(['llamar', 'telefonear', 'marcar'], 'llamar')).toEqual({
            main: null,
            isPlural: false,
            others: ['telefonear, marcar'],
        });
        expect(describeExpected(sentences, 'You are at work.')).toEqual({
            main: null,
            isPlural: false,
            others: ["You're at work."],
        });
        expect(describeExpected(['mesa'], 'mesa').others).toEqual([]);
    });

    test('does not repeat the given answer over capitals or final punctuation', () => {
        expect(describeExpected(sentences, 'you are at work').others).toEqual(["You're at work."]);
        expect(describeExpected(['llamar', 'marcar'], ' Llamar ').others).toEqual(['marcar']);
    });

    test('a long list of sentences is cut short', () => {
        const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((letter) => `This is ${letter}.`);
        expect(describeExpected(many).others).toEqual(many.slice(1, 4));
    });
});
