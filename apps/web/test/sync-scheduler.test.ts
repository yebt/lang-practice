import { expect, test } from 'bun:test';
import { createSyncScheduler, type Timers } from '../src/lib/sync/sync-scheduler';

/** Manual clock: `advance` fires due timers in order. */
class FakeTimers implements Timers {
    now = 0;
    private nextId = 1;
    private pending = new Map<number, { at: number; run: () => void }>();
    set = (run: () => void, ms: number) => {
        this.pending.set(this.nextId, { at: this.now + ms, run });
        return this.nextId++;
    };
    clear = (id: number) => void this.pending.delete(id);
    async advance(ms: number) {
        this.now += ms;
        for (const [id, timer] of [...this.pending]) {
            if (timer.at > this.now) continue;
            this.pending.delete(id);
            timer.run();
        }
        await Bun.sleep(0);
    }
}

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
