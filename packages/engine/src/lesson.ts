import { DIFFICULTIES, type ItemRef, type Review } from '@lp/contracts';
import { interleave } from './interleave';
import { itemKey } from './item-key';
import { listPracticeItems, type PracticeItem } from './practice-items';
import { relationStrengths } from './related-items';
import { inOrder, isSuccess, recovers } from './reviews';
import { replayCards } from './schedule';
import type { Knowledge, LessonOptions } from './types';

/** Share of the room left by overdue items that reinforcement may take from new items. */
const RELATED_SHARE = 0.5;

function shuffle<T>(items: T[], random: () => number): T[] {
    const shuffled = [...items];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
    }
    return shuffled;
}

const ascendingBy =
    <T>(valueOf: (item: T) => number) =>
    (a: T, b: T) =>
        valueOf(a) - valueOf(b);

/** Overdue, then reinforcement, then new, then whatever is closest to being forgotten. */
function pickAdaptively(items: PracticeItem[], k: Knowledge, o: LessonOptions): PracticeItem[] {
    const cards = replayCards(k.reviews, o.now);
    const strengths = relationStrengths(k, items, o.now);
    const strengthOf = (item: PracticeItem) => strengths.get(item.key) ?? 0;
    // New items sort before practised ones: they are the least remembered.
    const retrievabilityOf = (item: PracticeItem) => cards.get(item.key)?.retrievability ?? 0;
    const isNew = (item: PracticeItem) => !cards.has(item.key);
    const isDue = (item: PracticeItem) => (cards.get(item.key)?.due ?? Infinity) <= o.now;

    const shuffled = shuffle(items, o.random);
    const byRetrievability = shuffled.toSorted(ascendingBy(retrievabilityOf));
    const related = byRetrievability
        .filter((item) => strengthOf(item) > 0)
        .sort(ascendingBy((item) => -strengthOf(item)));
    const fresh = shuffled
        .filter(isNew)
        .sort(ascendingBy((item) => DIFFICULTIES.indexOf(item.difficulty)));

    const picked = new Set(byRetrievability.filter(isDue).slice(0, o.size));
    const take = (candidates: PracticeItem[], limit: number) => {
        const isAllowed = (item: PracticeItem) => !picked.has(item) && picked.size < limit;
        // One direction of a sense gives away the other, so a lesson avoids having both.
        const nodes = new Set([...picked].map((item) => item.node));
        for (const item of candidates) {
            if (!isAllowed(item) || nodes.has(item.node)) continue;
            picked.add(item);
            nodes.add(item.node);
        }
    };
    take(related, picked.size + Math.ceil((o.size - picked.size) * RELATED_SHARE));
    take(
        fresh.filter((item) => strengthOf(item) === 0),
        o.size,
    );
    take(related, o.size);
    take(byRetrievability, o.size);
    for (const item of byRetrievability) if (picked.size < o.size) picked.add(item);
    return [...picked];
}

/** Items with a mistake that no later lesson recovered, most recent mistake first. */
function pickMistakes(items: PracticeItem[], k: Knowledge): PracticeItem[] {
    const byKey = new Map(items.map((item) => [item.key, item]));
    const failed = new Map<string, Review>();
    for (const review of inOrder(k.reviews)) {
        const key = itemKey(review);
        const mistake = failed.get(key);
        if (!isSuccess(review)) failed.set(key, review);
        else if (mistake && recovers(review, mistake)) failed.delete(key);
    }
    return [...failed.values()]
        .sort(ascendingBy((review) => -review.reviewedAt))
        .flatMap((review) => byKey.get(itemKey(review)) ?? []);
}

function pickItems(o: LessonOptions, k: Knowledge): PracticeItem[] {
    const items = listPracticeItems(k);
    switch (o.mode) {
        case 'smart':
            return interleave(pickAdaptively(items, k, o));
        case 'topic': {
            const inTopic = items.filter((item) => item.topicIds.some((id) => id === o.topicId));
            return interleave(pickAdaptively(inTopic, k, o));
        }
        case 'random':
            return interleave(shuffle(items, o.random).slice(0, o.size));
        case 'mistakes':
            return pickMistakes(items, k).slice(0, o.size);
    }
}

/** Deterministic for a given `random`; empty when there is nothing to practise. */
export const buildLesson = (o: LessonOptions, k: Knowledge): ItemRef[] =>
    o.size <= 0 ? [] : pickItems(o, k).map((item) => item.ref);
