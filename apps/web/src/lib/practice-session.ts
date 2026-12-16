import type { ItemRef, Review } from '@lp/contracts';
import { itemKey } from '@lp/engine';
import { groupMistakes, isMistake } from './mistakes';

export interface Step {
    ref: ItemRef;
    isRetry: boolean;
    /** 1-based within its pass: the first one or the retries. */
    position: number;
    total: number;
}
export interface LessonResult {
    answered: number;
    correct: number;
    /** First answers that were wrong and are still to review. */
    mistakes: Review[];
}

/**
 * Where a lesson stands is derived from its stored reviews, never kept apart, so closing the tab
 * at any point resumes exactly there. A wrong item comes back once, after the first pass.
 */
export function nextStep(items: ItemRef[], reviews: Review[]): Step | null {
    const unique = uniqueItems(items);
    const attempts = attemptsByItem(reviews);
    const pending = unique.findIndex((ref) => !attempts.has(itemKey(ref)));
    if (pending >= 0) {
        return {
            ref: unique[pending]!,
            isRetry: false,
            position: pending + 1,
            total: unique.length,
        };
    }
    const failed = unique
        .map((ref) => ({ ref, attempts: attempts.get(itemKey(ref))! }))
        .filter((item) => isMistake(item.attempts[0]!))
        .sort((a, b) => a.attempts[0]!.reviewedAt - b.attempts[0]!.reviewedAt);
    const retry = failed.findIndex((item) => item.attempts.length === 1);
    if (retry < 0) return null;
    return { ref: failed[retry]!.ref, isRetry: true, position: retry + 1, total: failed.length };
}

/** Scored on the first answer to each item. */
export function lessonResult(items: ItemRef[], reviews: Review[]): LessonResult {
    const attempts = attemptsByItem(reviews);
    const first = uniqueItems(items).flatMap((ref) => attempts.get(itemKey(ref))?.[0] ?? []);
    const failed = first.filter(isMistake);
    const recovered = new Set(
        groupMistakes(reviews).flatMap((group) => (group.isRecovered ? group.key : [])),
    );
    const mistakes = failed.filter((review) => !recovered.has(itemKey(review)));
    return { answered: first.length, correct: first.length - failed.length, mistakes };
}

function uniqueItems(items: ItemRef[]): ItemRef[] {
    return [...new Map(items.map((ref) => [itemKey(ref), ref])).values()];
}

function attemptsByItem(reviews: Review[]): Map<string, Review[]> {
    return Map.groupBy(
        reviews.toSorted((a, b) => a.reviewedAt - b.reviewedAt),
        itemKey,
    );
}
