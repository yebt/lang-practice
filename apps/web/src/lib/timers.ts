/** Injected where a test needs to control the clock. */
export interface Timers {
    set(run: () => void, ms: number): number;
    clear(id: number): void;
}

export const browserTimers: Timers = {
    set: (run, ms) => window.setTimeout(run, ms),
    clear: (id) => window.clearTimeout(id),
};
