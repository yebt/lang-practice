/** Concurrent calls with the same key share one execution; results are not kept afterwards. */
export function createSingleFlight<T>() {
    const running = new Map<string, Promise<T>>();
    return (key: string, task: () => Promise<T>): Promise<T> => {
        const current = running.get(key);
        if (current) return current;
        const started = task().finally(() => running.delete(key));
        running.set(key, started);
        return started;
    };
}
