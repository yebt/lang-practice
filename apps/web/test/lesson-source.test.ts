import { describe, expect, test } from 'bun:test';
import { emptyChanges, type Lesson } from '@lp/contracts';
import { createLessonSource } from '../src/lib/lesson-source';

const lesson = (id: string): Lesson => ({
    id,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    title: id,
    mode: 'smart',
    topicId: null,
    items: [{ itemType: 'sense', itemId: 's', direction: 'en_es' }],
    completedAt: null,
});

function setup() {
    const stored = { ...emptyChanges(), lessons: [lesson('stored')] };
    let reads = 0;
    const source = createLessonSource(async () => {
        reads++;
        return stored;
    });
    return { source, stored, reads: () => reads };
}

describe('createLessonSource', () => {
    test('a lesson just built opens with what it was built from', async () => {
        const { source, reads } = setup();
        source.prepare(lesson('new'), await source.read());
        const opened = await source.open('new');
        expect(opened.lessons.map(({ id }) => id)).toEqual(['stored', 'new']);
        expect(reads()).toBe(1);
    });

    test('any other lesson is read from disk', async () => {
        const { source, stored, reads } = setup();
        source.prepare(lesson('new'), stored);
        expect(await source.open('stored')).toBe(stored);
        expect(reads()).toBe(1);
    });

    test('coming back to a lesson reads it again, with its answers', async () => {
        const { source, stored } = setup();
        source.prepare(lesson('new'), stored);
        await source.open('new');
        expect(await source.open('new')).toBe(stored);
    });
});
