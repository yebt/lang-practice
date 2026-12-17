import { expect, test } from 'bun:test';
import { ACTIVE_POLL_MS, finishedSince, nextPollDelay } from '../src/lib/queue/polling';
import { order, task } from './queue-fixtures';

test('polls often while something is being prepared and the page is visible', () => {
    expect(nextPollDelay({ isVisible: true, hasActive: true, idleRounds: 7 })).toBe(ACTIVE_POLL_MS);
    expect(ACTIVE_POLL_MS).toBeGreaterThanOrEqual(3_000);
    expect(ACTIVE_POLL_MS).toBeLessThanOrEqual(5_000);
});

test('never polls a hidden page', () => {
    expect(nextPollDelay({ isVisible: false, hasActive: true, idleRounds: 0 })).toBeNull();
});

test('backs off while idle, up to a ceiling', () => {
    const delays = [0, 1, 2, 3, 4, 10].map((idleRounds) =>
        nextPollDelay({ isVisible: true, hasActive: false, idleRounds }),
    );
    for (let i = 1; i < delays.length; i++)
        expect(delays[i]!).toBeGreaterThanOrEqual(delays[i - 1]!);
    expect(delays[0]!).toBeGreaterThan(ACTIVE_POLL_MS);
    expect(delays.at(-1)).toBe(delays.at(-2));
    expect(delays.at(-1)!).toBeLessThanOrEqual(5 * 60_000);
});

test('reports the tasks and orders that finished since the last look', () => {
    const before = [
        order({
            state: 'running',
            tasks: [task({ id: 'a', state: 'running' }), task({ id: 'b', state: 'queued' })],
        }),
    ];
    const after = [
        order({
            state: 'running',
            tasks: [
                task({ id: 'a', state: 'done', items: 10 }),
                task({ id: 'b', state: 'running' }),
            ],
        }),
    ];
    const changes = finishedSince(before, after);
    expect(changes.tasks.map((row) => row.id)).toEqual(['a']);
    expect(changes.orders).toEqual([]);

    const done = [
        order({
            state: 'done',
            tasks: [task({ id: 'a', state: 'done' }), task({ id: 'b', state: 'done' })],
        }),
    ];
    const end = finishedSince(after, done);
    expect(end.tasks.map((row) => row.id)).toEqual(['b']);
    expect(end.orders.map((row) => row.id)).toEqual(['order-1']);
});

test('a failed order counts as finished, a known finished one does not count twice', () => {
    const failed = order({ state: 'failed', tasks: [task({ state: 'failed' })] });
    expect(finishedSince([order({ state: 'running' })], [failed]).orders).toHaveLength(1);
    expect(finishedSince([failed], [failed]).orders).toHaveLength(0);
});

test('an order never seen before is not news', () => {
    const done = order({ state: 'done', tasks: [task({ state: 'done' })] });
    expect(finishedSince([], [done])).toEqual({ tasks: [], orders: [] });
});
