import { expect, test } from 'bun:test';
import { emptyChanges, type PartOfSpeech } from '@lp/contracts';
import { buildQuestion, grade } from '@lp/engine';
import { describeOtherUse } from '../src/lib/other-use';
import { PART_OF_SPEECH_OPTIONS } from '../src/lib/labels';
import { entry, sense } from './fixtures';

/** The notice after answering the `typed` sense when the `asked` one was wanted. */
function notice(asked: PartOfSpeech, typed: PartOfSpeech, definition: string | null = null) {
    const k = {
        ...emptyChanges(),
        entries: [entry('e', 'gaslight')],
        senses: [
            sense('asked', 'e', { partOfSpeech: asked, translations: ['uno'], definition }),
            sense('typed', 'e', { partOfSpeech: typed, translations: ['otro'] }),
        ],
    };
    const question = buildQuestion({ itemType: 'sense', itemId: 'asked', direction: 'en_es' }, k)!;
    return describeOtherUse(question, grade('otro', question).otherUse!);
}

test('names the part of speech that was answered and the one that is asked', () => {
    expect(notice('noun', 'verb')).toBe(
        'Eso es «gaslight» como verbo. Aquí se pide el sustantivo.',
    );
});

test('points at the hint when both are the same part of speech', () => {
    expect(notice('noun', 'noun', 'Lámpara antigua')).toBe(
        'Ese es otro significado de «gaslight». Fíjate en la pista.',
    );
});

test('every part of speech has the right article', () => {
    const asked = PART_OF_SPEECH_OPTIONS.map(([partOfSpeech]) =>
        notice(partOfSpeech, partOfSpeech === 'noun' ? 'verb' : 'noun').replace(
            /^.* se pide (.*)\.$/,
            '$1',
        ),
    );
    expect(asked.sort()).toEqual(
        [
            'el sustantivo',
            'el verbo',
            'el adjetivo',
            'el adverbio',
            'el pronombre',
            'la preposición',
            'la conjunción',
            'el determinante',
            'la interjección',
            'el verbo compuesto',
            'el modismo',
            'la frase',
            'otro uso',
        ].sort(),
    );
});

test('the generic part of speech reads naturally when it was answered', () => {
    expect(notice('noun', 'other')).toBe(
        'Eso es «gaslight» en otro uso. Aquí se pide el sustantivo.',
    );
});
