import { emptyChanges, type Review } from '@lp/contracts';
import { SvelteMap } from 'svelte/reactivity';
import { api, errorMessage } from '../api';
import { connection } from './connection.svelte';

type Request = { state: 'loading' } | { state: 'failed'; message: string };

/** Lives outside the screens, so an explanation keeps loading while the lesson goes on. */
class ExplanationRequests {
    private requests = new SvelteMap<string, Request>();

    of = (reviewId: string): Request | undefined => this.requests.get(reviewId);

    async ask(review: Review) {
        if (this.requests.get(review.id)?.state === 'loading') return;
        this.requests.set(review.id, { state: 'loading' });
        try {
            const { explanation } = await api.explain({ review: $state.snapshot(review) });
            await connection.merge({ ...emptyChanges(), explanations: [explanation] });
            this.requests.delete(review.id);
        } catch (error) {
            this.requests.set(review.id, { state: 'failed', message: errorMessage(error) });
        }
    }
}

export const explanationRequests = new ExplanationRequests();
