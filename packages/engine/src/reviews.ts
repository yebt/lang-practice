import type { Review } from '@lp/contracts';
import { live } from './live-rows';

/** Live reviews in the order they happened; the id breaks ties so every device agrees. */
export const inOrder = (reviews: Review[]): Review[] =>
    live(reviews).sort((a, b) => a.reviewedAt - b.reviewedAt || (a.id < b.id ? -1 : 1));

/** `almost` is a success: the word was recalled, only its spelling slipped. */
export const isSuccess = (review: Review): boolean =>
    review.isOverridden || review.verdict !== 'wrong';

/**
 * A success recovers a mistake only in a later lesson: a retry inside the lesson where it failed
 * shows short-term memory, not recall. A disputed answer counts wherever it was given.
 */
export const recovers = (review: Review, mistake: Review): boolean =>
    isSuccess(review) &&
    (review.isOverridden || review.lessonId === null || review.lessonId !== mistake.lessonId);
