import { expect, test } from 'bun:test';
import {
    estimateOrder,
    formatWait,
    isSlow,
    plannedKinds,
    runningText,
    waitMessage,
} from '../src/lib/queue/waits';
import { task, timing } from './queue-fixtures';

test('waits are told in rounded minutes', () => {
    expect(formatWait(20_000)).toBe('menos de 1 min');
    expect(formatWait(80_000)).toBe('cerca de 1 min');
    expect(formatWait(170_000)).toBe('unos 3 min');
});

test('the planned tasks add the syllabus when the topic has none', () => {
    const order = {
        kinds: ['words', 'lesson'] as const,
        difficulties: ['easy', 'medium'] as const,
    };
    expect(plannedKinds({ ...order, needsSyllabus: false })).toEqual([
        'words',
        'words',
        'lesson',
        'lesson',
    ]);
    expect(plannedKinds({ ...order, needsSyllabus: true })[0]).toBe('syllabus');
});

test('a measured wait adds the usual time of each task and names a shared model', () => {
    const current = [
        timing({ action: 'words', medianMs: 30_000 }),
        timing({ action: 'lesson', medianMs: 60_000 }),
    ];
    const wait = estimateOrder(['words', 'lesson', 'lesson'], 'batch', current);
    expect(wait).toEqual({ type: 'measured', ms: 150_000, model: 'acme/model', isAtLeast: false });
    expect(waitMessage(wait)).toBe('Suele tardar unos 3 min con acme/model.');
});

test('different models are not named, and covering a level is a lower bound', () => {
    const current = [
        timing({ action: 'words', model: 'a/one', medianMs: 30_000 }),
        timing({ action: 'lesson', model: 'b/two', medianMs: 30_000 }),
    ];
    const wait = estimateOrder(['words', 'lesson'], 'cover', current);
    expect(waitMessage(wait)).toBe('Suele tardar cerca de 1 min o más.');
});

test('a free model without measurements warns that it may take minutes', () => {
    const current = [
        timing({ action: 'topics', medianMs: 20_000 }),
        timing({ action: 'lesson', isFree: true, medianMs: null, count: 0, p90Ms: null }),
    ];
    const wait = estimateOrder(['syllabus', 'lesson'], 'batch', current);
    expect(wait).toEqual({ type: 'free' });
    expect(waitMessage(wait)).toBe('Modelo gratuito: puede tardar varios minutos.');
});

test('a paid model without measurements says nothing about time', () => {
    const current = [timing({ action: 'lesson', medianMs: null, count: 0 })];
    expect(waitMessage(estimateOrder(['lesson'], 'batch', current))).toBeNull();
    expect(waitMessage(estimateOrder(['lesson'], 'batch', []))).toBeNull();
});

test('a task is slow after twice its usual time', () => {
    expect(isSlow(119_000, 60_000)).toBe(false);
    expect(isSlow(121_000, 60_000)).toBe(true);
    expect(isSlow(10_000_000, null)).toBe(false);
});

test('a running task says how long it usually takes', () => {
    expect(runningText(task({ state: 'running', estimatedMs: 120_000 }))).toBe(
        'Preparando · unos 2 min',
    );
    expect(runningText(task({ state: 'running' }))).toBe('Preparando');
});
