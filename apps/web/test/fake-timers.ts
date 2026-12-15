import type { Timers } from '../src/lib/timers';

/** Manual clock: `advance` fires due timers in order. */
export class FakeTimers implements Timers {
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
