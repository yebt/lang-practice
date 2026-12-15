import { expect, test } from 'bun:test';
import { createSyncScheduler } from '../src/lib/sync/sync-scheduler';
import { FakeTimers } from './fake-timers';

test('several writes in a row produce one debounced sync', async () => {
    const timers = new FakeTimers();
    let runs = 0;
    const scheduler = createSyncScheduler(async () => void runs++, timers);
    scheduler.afterWrite();
    await timers.advance(1000);
    scheduler.afterWrite();
    await timers.advance(1000);
    expect(runs).toBe(0);
    await timers.advance(1000);
    expect(runs).toBe(1);
});

test('failures back off progressively and a success resets the delay', async () => {
    const timers = new FakeTimers();
    const runs: number[] = [];
    let isDown = true;
    const scheduler = createSyncScheduler(async () => {
        runs.push(timers.now);
        if (isDown) throw new Error('down');
    }, timers);
    await scheduler.now();
    await timers.advance(5_000);
    await timers.advance(5_000);
    expect(runs).toEqual([0, 5_000]);
    await timers.advance(5_000);
    expect(runs).toEqual([0, 5_000, 15_000]);
    isDown = false;
    await scheduler.now();
    await timers.advance(600_000);
    expect(runs).toHaveLength(4);
});

test('a write while the server is down does not shorten the backoff', async () => {
    const timers = new FakeTimers();
    let runs = 0;
    const scheduler = createSyncScheduler(async () => {
        runs++;
        throw new Error('down');
    }, timers);
    await scheduler.now();
    scheduler.afterWrite();
    await timers.advance(2_500);
    expect(runs).toBe(1);
    await timers.advance(2_500);
    expect(runs).toBe(2);
});
