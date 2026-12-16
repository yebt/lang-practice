import type { Explanation, Review } from '@lp/contracts';
import { itemKey, recovers } from '@lp/engine';

export interface MistakeGroup {
    key: string;
    /** The wrong answers, newest first. Never empty. */
    answers: [Review, ...Review[]];
    /** The learner has answered it well since then, in a later lesson. */
    isRecovered: boolean;
}

export const isMistake = (review: Review): boolean =>
    review.verdict === 'wrong' && !review.isOverridden;

/** The learner disputes the verdict: it counts as correct from now on. */
export const overrideReview = (review: Review): Review => ({ ...review, isOverridden: true });

/**
 * An explanation already read for an older failure is still the useful one, unless it says that
 * the older answer was valid: that does not apply to the one on screen.
 */
export function reviewToExplain({ answers }: MistakeGroup, explanations: Explanation[]): Review {
    const byReview = new Map(explanations.map((row) => [row.reviewId, row]));
    const isUseful = (review: Review) =>
        review === answers[0]
            ? byReview.has(review.id)
            : byReview.get(review.id)?.isAnswerAcceptable === false;
    return answers.find(isUseful) ?? answers[0];
}

/** Still-failing items first, then the most recent. */
export function groupMistakes(reviews: Review[]): MistakeGroup[] {
    const groups = new Map<string, MistakeGroup>();
    for (const review of reviews.toSorted((a, b) => a.reviewedAt - b.reviewedAt)) {
        const key = itemKey(review);
        const group = groups.get(key);
        if (isMistake(review)) {
            const answers: MistakeGroup['answers'] = [review, ...(group?.answers ?? [])];
            groups.set(key, { key, answers, isRecovered: false });
        } else if (group && recovers(review, group.answers[0])) {
            group.isRecovered = true;
        }
    }
    return [...groups.values()].sort(
        (a, b) =>
            Number(a.isRecovered) - Number(b.isRecovered) ||
            b.answers[0].reviewedAt - a.answers[0].reviewedAt,
    );
}
