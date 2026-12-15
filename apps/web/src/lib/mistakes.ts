import type { Review } from '@lp/contracts';
import { itemKey } from '@lp/engine';

export interface MistakeGroup {
    key: string;
    /** The wrong answers, newest first. Never empty. */
    answers: [Review, ...Review[]];
    /** The learner has answered it well since then. */
    isRecovered: boolean;
}

export const isMistake = (review: Review): boolean =>
    review.verdict === 'wrong' && !review.isOverridden;

/** Still-failing items first, then the most recent. */
export function groupMistakes(reviews: Review[]): MistakeGroup[] {
    const groups = new Map<string, MistakeGroup>();
    for (const review of reviews.toSorted((a, b) => a.reviewedAt - b.reviewedAt)) {
        const key = itemKey(review);
        const group = groups.get(key);
        if (isMistake(review)) {
            const answers: MistakeGroup['answers'] = [review, ...(group?.answers ?? [])];
            groups.set(key, { key, answers, isRecovered: false });
        } else if (group) {
            group.isRecovered = true;
        }
    }
    return [...groups.values()].sort(
        (a, b) =>
            Number(a.isRecovered) - Number(b.isRecovered) ||
            b.answers[0].reviewedAt - a.answers[0].reviewedAt,
    );
}
