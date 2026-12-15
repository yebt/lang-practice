import { expect, test } from 'bun:test';
import { emptyChanges, type Exercise, type ItemRef } from '@lp/contracts';
import { questionLanguages } from '../src/lib/question-language';

const ask = (type: Exercise['type'], prompt: string) => {
    const exercise: Exercise = {
        id: 'x1',
        createdAt: 1,
        updatedAt: 1,
        deletedAt: null,
        type,
        prompt,
        hint: null,
        answers: ['were'],
        options: type === 'multiple_choice' ? ['was', 'were'] : null,
        difficulty: 'easy',
        topicIds: [],
        conceptIds: [],
        senseIds: [],
        isVariation: false,
        source: 'ai',
    };
    const ref: ItemRef = { itemType: 'exercise', itemId: 'x1', direction: 'none' };
    return questionLanguages({ ref }, { ...emptyChanges(), exercises: [exercise] });
};

test('knows the language of prompt and answer when the exercise type settles it', () => {
    expect(ask('translate_to_en', 'Estoy cansado.')).toEqual({ prompt: 'es', answer: 'en' });
    expect(ask('translate_to_es', 'I am tired.')).toEqual({ prompt: 'en', answer: 'es' });
    expect(ask('fill_blank', 'We ___ tired.')).toEqual({ prompt: 'en', answer: 'en' });
});

test('a multiple choice is English only when it completes a sentence', () => {
    expect(ask('multiple_choice', 'We ___ tired.')).toEqual({ prompt: 'en', answer: 'en' });
    expect(ask('multiple_choice', '¿Qué significa «call»?')).toEqual({
        prompt: 'es',
        answer: null,
    });
});
