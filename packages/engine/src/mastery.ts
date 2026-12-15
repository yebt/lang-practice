import { live, liveSenses } from './live-rows';
import { inOrder, isSuccess } from './reviews';
import type { Knowledge } from './types';

/** Bayesian Knowledge Tracing parameters, shared by every concept. */
const P_KNOWN_AT_START = 0.2;
/** Chance of learning the concept from one answer, right or wrong. */
const P_LEARN = 0.15;
/** Chance of failing although the concept is known. */
const P_SLIP = 0.1;
/** Chance of succeeding although the concept is unknown. */
const P_GUESS = 0.2;

function updateMastery(known: number, succeeded: boolean): number {
    const ifKnown = known * (succeeded ? 1 - P_SLIP : P_SLIP);
    const ifUnknown = (1 - known) * (succeeded ? P_GUESS : 1 - P_GUESS);
    const posterior = ifKnown / (ifKnown + ifUnknown);
    return posterior + (1 - posterior) * P_LEARN;
}

/** Probability (0..1) that each concept is known. Concepts without reviews are absent. */
export function conceptMastery(k: Knowledge): Map<string, number> {
    const liveConcepts = new Set(live(k.concepts).map((concept) => concept.id));
    const conceptsByItem = new Map<string, string[]>([
        ...liveSenses(k).map(({ sense }) => [`sense:${sense.id}`, sense.conceptIds] as const),
        ...live(k.exercises).map((row) => [`exercise:${row.id}`, row.conceptIds] as const),
    ]);
    const mastery = new Map<string, number>();
    for (const review of inOrder(k.reviews)) {
        const conceptIds = conceptsByItem.get(`${review.itemType}:${review.itemId}`) ?? [];
        for (const id of new Set(conceptIds)) {
            if (!liveConcepts.has(id)) continue;
            const known = mastery.get(id) ?? P_KNOWN_AT_START;
            mastery.set(id, updateMastery(known, isSuccess(review)));
        }
    }
    return mastery;
}
