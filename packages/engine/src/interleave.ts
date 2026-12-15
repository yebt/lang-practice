import type { PracticeItem } from './practice-items';

const groupsOf = (item: PracticeItem) => [
    ...item.contentNodes.filter((node) => node.startsWith('entry:')),
    ...item.conceptIds,
];

const canFollow = (a: PracticeItem | undefined, b: PracticeItem | undefined) => {
    if (!a || !b) return true;
    const groups = groupsOf(a);
    return !groupsOf(b).some((group) => groups.includes(group));
};

/**
 * Keeps the given order as far as possible while separating items of the same entry or concept.
 * When only conflicting items remain, they go back into the latest earlier gap, or last if there is none.
 */
export function interleave(items: PracticeItem[]): PracticeItem[] {
    const pending = [...items];
    const ordered: PracticeItem[] = [];
    while (pending.length > 0) {
        const next = pending.findIndex((item) => canFollow(ordered.at(-1), item));
        const [item] = pending.splice(Math.max(next, 0), 1);
        const gap =
            next >= 0
                ? -1
                : ordered.findLastIndex(
                      (after, i) => canFollow(ordered[i - 1], item) && canFollow(item, after),
                  );
        ordered.splice(gap < 0 ? ordered.length : gap, 0, item!);
    }
    return ordered;
}
