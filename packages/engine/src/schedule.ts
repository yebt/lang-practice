import type { Review } from '@lp/contracts';
import { Rating } from 'ts-fsrs';
import { FSRS7_DEFAULT_WEIGHTS, FSRS7Model } from 'ts-fsrs/models/fsrs-7';
import { itemKey } from './item-key';
import { inOrder } from './reviews';
import type { CardState } from './types';

const DAY_MS = 86_400_000;
/** A card is due when the chance of recalling it drops to this value. */
const DESIRED_RETENTION = 0.9;

// The model is used without the library's scheduler, which validates every step and takes seconds
// to replay a long history. The model alone has no fuzz and no learning steps.
const model = FSRS7Model.create({ config: { weights: FSRS7_DEFAULT_WEIGHTS } });
type Memory = ReturnType<typeof model.step>;

interface Progress {
    first: Review;
    memory: Memory;
    lastReviewedAt: number;
    reps: number;
    lapses: number;
}

function ratingOf(review: Review) {
    if (review.isOverridden || review.verdict === 'correct') return Rating.Good;
    return review.verdict === 'almost' ? Rating.Hard : Rating.Again;
}

const daysBetween = (from: number, to: number) => Math.max(0, to - from) / DAY_MS;

function advance(previous: Progress | undefined, review: Review): Progress {
    const rating = ratingOf(review);
    const memory = model.step({
        memoryState: previous?.memory ?? null,
        elapsedDays: previous ? daysBetween(previous.lastReviewedAt, review.reviewedAt) : 0,
        rating,
    });
    return {
        first: previous?.first ?? review,
        memory,
        lastReviewedAt: review.reviewedAt,
        reps: (previous?.reps ?? 0) + 1,
        lapses: (previous?.lapses ?? 0) + (previous && rating === Rating.Again ? 1 : 0),
    };
}

function toCard(key: string, progress: Progress, now: number): CardState {
    const { first, memory, lastReviewedAt, reps, lapses } = progress;
    const intervalDays = model.nextInterval(memory, DESIRED_RETENTION);
    return {
        key,
        ref: { itemType: first.itemType, itemId: first.itemId, direction: first.direction },
        due: Math.round(lastReviewedAt + intervalDays * DAY_MS),
        stability: memory.stability,
        difficulty: memory.difficulty,
        reps,
        lapses,
        retrievability: model.forgettingCurve(memory, daysBetween(lastReviewedAt, now)),
    };
}

/** Scheduling state per item key at `now`, whatever the order of `reviews`. */
export function replayCards(reviews: Review[], now: number): Map<string, CardState> {
    const progress = new Map<string, Progress>();
    for (const review of inOrder(reviews)) {
        const key = itemKey(review);
        progress.set(key, advance(progress.get(key), review));
    }
    return new Map([...progress].map(([key, state]) => [key, toCard(key, state, now)]));
}
