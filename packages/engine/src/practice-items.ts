import type { Difficulty, ItemRef } from '@lp/contracts';
import { itemKey } from './item-key';
import { live, liveSenses } from './live-rows';
import type { Knowledge } from './types';

/** Something the learner can be asked now, with the graph nodes it belongs to. */
export interface PracticeItem {
    key: string;
    ref: ItemRef;
    difficulty: Difficulty;
    /** `sense:<id>` or `exercise:<id>`; both directions of a sense share it. */
    node: string;
    /** Itself, its senses and entries, as `<type>:<id>`. */
    contentNodes: string[];
    conceptIds: string[];
    topicIds: string[];
}

/** Senses answered correctly from English, or already practised from Spanish. */
function unlockedForSpanishToEnglish(k: Knowledge): Set<string> {
    const unlocking = live(k.reviews).filter(
        (review) =>
            review.itemType === 'sense' &&
            (review.direction === 'es_en' || review.isOverridden || review.verdict === 'correct'),
    );
    return new Set(unlocking.map((review) => review.itemId));
}

export function listPracticeItems(k: Knowledge): PracticeItem[] {
    const topicByConcept = new Map(live(k.concepts).map((row) => [row.id, row.topicId]));
    const topicsOf = (row: { topicIds: string[]; conceptIds: string[] }) => {
        const viaConcepts = row.conceptIds.flatMap((id) => topicByConcept.get(id) ?? []);
        return [...new Set([...row.topicIds, ...viaConcepts])];
    };
    const unlocked = unlockedForSpanishToEnglish(k);
    const senses = liveSenses(k).map(({ sense }) => sense);
    const entryBySense = new Map(senses.map((sense) => [sense.id, sense.entryId]));

    const senseItems = senses.flatMap((sense) => {
        const directions = unlocked.has(sense.id)
            ? (['en_es', 'es_en'] as const)
            : (['en_es'] as const);
        return directions.map((direction): PracticeItem => {
            const ref: ItemRef = { itemType: 'sense', itemId: sense.id, direction };
            return {
                key: itemKey(ref),
                ref,
                difficulty: sense.difficulty,
                node: `sense:${sense.id}`,
                contentNodes: [`sense:${sense.id}`, `entry:${sense.entryId}`],
                conceptIds: sense.conceptIds,
                topicIds: topicsOf(sense),
            };
        });
    });
    const exerciseItems = live(k.exercises).map((exercise): PracticeItem => {
        const ref: ItemRef = { itemType: 'exercise', itemId: exercise.id, direction: 'none' };
        const linkedSenses = exercise.senseIds.filter((id) => entryBySense.has(id));
        return {
            key: itemKey(ref),
            ref,
            difficulty: exercise.difficulty,
            node: `exercise:${exercise.id}`,
            contentNodes: [
                `exercise:${exercise.id}`,
                ...linkedSenses.map((id) => `sense:${id}`),
                ...new Set(linkedSenses.map((id) => `entry:${entryBySense.get(id)}`)),
            ],
            conceptIds: exercise.conceptIds,
            topicIds: topicsOf(exercise),
        };
    });
    return [...senseItems, ...exerciseItems];
}
