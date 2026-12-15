import type { Sense, Exercise } from '@lp/contracts';

/**
 * Existing rows that turned out to teach the requested topic. Only their links change, so
 * whatever the learner edited stays as it is.
 */
export class RowLinks<T extends Sense | Exercise> {
    private readonly linked = new Map<string, T>();

    constructor(private readonly now: number) {}

    add(stored: T, topicIds: string[], conceptIds: string[]): void {
        const row = this.linked.get(stored.id) ?? stored;
        const topics = union(row.topicIds, topicIds);
        const concepts = union(row.conceptIds, conceptIds);
        if (topics.length === row.topicIds.length && concepts.length === row.conceptIds.length) {
            return;
        }
        this.linked.set(stored.id, {
            ...row,
            topicIds: topics,
            conceptIds: concepts,
            // The learner's clock may be ahead, and only a greater value wins the sync.
            updatedAt: Math.max(this.now, stored.updatedAt + 1),
        });
    }

    get rows(): T[] {
        return [...this.linked.values()];
    }
}

const union = (a: string[], b: string[]): string[] => [...new Set([...a, ...b])];
