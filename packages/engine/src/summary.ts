import { live } from './live-rows';
import { listPracticeItems } from './practice-items';
import { isSuccess } from './reviews';
import { replayCards } from './schedule';
import type { Knowledge, Summary } from './types';

/** An item is learned once it is expected to stay in memory for this long. */
const LEARNED_STABILITY_DAYS = 7;

/**
 * Counts practisable items: due now, never answered, and learned. `accuracy` is the share of all
 * answers that were successful, or null without answers.
 */
export function summarize(k: Knowledge, now: number): Summary {
    const cards = replayCards(k.reviews, now);
    const states = listPracticeItems(k).map((item) => cards.get(item.key));
    const reviews = live(k.reviews);
    return {
        due: states.filter((card) => card && card.due <= now).length,
        fresh: states.filter((card) => !card).length,
        learned: states.filter((card) => card && card.stability >= LEARNED_STABILITY_DAYS).length,
        accuracy: reviews.length ? reviews.filter(isSuccess).length / reviews.length : null,
    };
}
