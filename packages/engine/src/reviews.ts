import type { Review } from '@lp/contracts';
import { live } from './live-rows';

/** Live reviews in the order they happened; the id breaks ties so every device agrees. */
export const inOrder = (reviews: Review[]): Review[] =>
    live(reviews).sort((a, b) => a.reviewedAt - b.reviewedAt || (a.id < b.id ? -1 : 1));

/** `almost` is a success: the word was recalled, only its spelling slipped. */
export const isSuccess = (review: Review): boolean =>
    review.isOverridden || review.verdict !== 'wrong';
