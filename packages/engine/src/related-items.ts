import { live } from './live-rows';
import { conceptMastery } from './mastery';
import type { PracticeItem } from './practice-items';
import { inOrder, isSuccess } from './reviews';
import type { Knowledge } from './types';

const RECENT_FAILURE_MS = 7 * 86_400_000;
const MAX_RECENT_FAILURES = 20;
const WEAK_MASTERY = 0.5;

const LINKED_BY_EDGE = 3;
const SAME_CONCEPT_OR_ENTRY = 2;
const SAME_TOPIC = 1;

const nodesOf = (item: PracticeItem) => [
    ...item.contentNodes,
    ...item.conceptIds.map((id) => `concept:${id}`),
    ...item.topicIds.map((id) => `topic:${id}`),
];

function recentFailures(k: Knowledge, items: PracticeItem[], now: number): PracticeItem[] {
    const failedNodes = inOrder(k.reviews)
        .filter((review) => !isSuccess(review) && review.reviewedAt >= now - RECENT_FAILURE_MS)
        .map((review) => `${review.itemType}:${review.itemId}`);
    const recent = new Set([...new Set(failedNodes.toReversed())].slice(0, MAX_RECENT_FAILURES));
    return items.filter((item) => recent.has(item.node));
}

function nodesOneEdgeAway(k: Knowledge, nodes: Set<string>): Set<string> {
    const reached = new Set<string>();
    for (const edge of live(k.edges)) {
        const from = `${edge.fromType}:${edge.fromId}`;
        const to = `${edge.toType}:${edge.toId}`;
        if (nodes.has(from)) reached.add(to);
        if (nodes.has(to)) reached.add(from);
    }
    return reached;
}

/**
 * How strongly each item is related to what the learner is getting wrong: a weak concept, or one
 * hop in the graph from a recent failure. Unrelated items are absent.
 */
export function relationStrengths(
    k: Knowledge,
    items: PracticeItem[],
    now: number,
): Map<string, number> {
    const failed = recentFailures(k, items, now);
    const linked = nodesOneEdgeAway(k, new Set(failed.flatMap(nodesOf)));
    const close = new Set([
        ...failed.flatMap((item) => item.contentNodes),
        ...failed.flatMap((item) => item.conceptIds.map((id) => `concept:${id}`)),
        ...[...conceptMastery(k)]
            .filter(([, mastery]) => mastery < WEAK_MASTERY)
            .map(([id]) => `concept:${id}`),
    ]);
    const topics = new Set(failed.flatMap((item) => item.topicIds.map((id) => `topic:${id}`)));

    const strengths = new Map<string, number>();
    for (const item of items) {
        const nodes = nodesOf(item);
        if (nodes.some((node) => linked.has(node))) strengths.set(item.key, LINKED_BY_EDGE);
        else if (nodes.some((node) => close.has(node)))
            strengths.set(item.key, SAME_CONCEPT_OR_ENTRY);
        else if (nodes.some((node) => topics.has(node))) strengths.set(item.key, SAME_TOPIC);
    }
    return strengths;
}
