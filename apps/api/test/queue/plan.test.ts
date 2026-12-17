import { expect, test } from 'bun:test';
import { planTasks } from '../../src/queue/plan';

const shape = (tasks: { kind: string; difficulty: string | null }[]) =>
    tasks.map(({ kind, difficulty }) => `${kind}:${difficulty}`);

test('a topic without a syllabus starts with one', () => {
    const tasks = planTasks({ kinds: ['words'], difficulties: ['easy'] }, true);
    expect(shape(tasks)).toEqual(['syllabus:null', 'words:easy']);
});

test('words, then lessons, then variations, each from easy to hard', () => {
    const tasks = planTasks(
        { kinds: ['variations', 'lesson', 'words'], difficulties: ['hard', 'easy'] },
        false,
    );
    expect(shape(tasks)).toEqual([
        'words:easy',
        'words:hard',
        'lesson:easy',
        'lesson:hard',
        'variations:easy',
        'variations:hard',
    ]);
});

test('repeated kinds and difficulties count once', () => {
    const tasks = planTasks(
        { kinds: ['lesson', 'lesson'], difficulties: ['medium', 'medium'] },
        false,
    );
    expect(shape(tasks)).toEqual(['lesson:medium']);
});
