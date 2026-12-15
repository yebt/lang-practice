import { expect, test } from 'bun:test';
import type { Concept } from '@lp/contracts';
import { orderConcepts } from '../src/lib/concepts';

const concept = (label: string, difficulty: Concept['difficulty'], createdAt: number): Concept => ({
    id: label,
    createdAt,
    updatedAt: 1,
    deletedAt: null,
    topicId: 't',
    label,
    difficulty,
    targetWords: 0,
    targetExercises: 1,
});

test('orders by level, then creation, then label', () => {
    const rows = [
        concept('pasado', 'hard', 1),
        concept('negaciones', 'easy', 1),
        concept('zonas', 'easy', 0),
        concept('preguntas', 'medium', 1),
        concept('áreas', 'easy', 1),
    ];
    const expected = ['zonas', 'áreas', 'negaciones', 'preguntas', 'pasado'];
    expect(orderConcepts(rows).map(({ label }) => label)).toEqual(expected);
    expect(orderConcepts(rows.toReversed()).map(({ label }) => label)).toEqual(expected);
});
