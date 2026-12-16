<script lang="ts">
    import type { Review } from '@lp/contracts';
    import { explanationRequests } from '../lib/state/explanations.svelte';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import AiButton from './AiButton.svelte';

    interface Props {
        review: Review;
        /** Offered when the model considers the answer valid. */
        onaccept?: (() => void) | undefined;
        isCollapsed?: boolean;
    }
    let { review, onaccept, isCollapsed = false }: Props = $props();

    const explanation = $derived(
        knowledge.current.explanations.find((row) => row.reviewId === review.id),
    );
    const request = $derived(explanationRequests.of(review.id));
</script>

{#snippet body()}
    {#if explanation}
        <div class="body">
            <p>{explanation.summary}</p>
            {#if explanation.rule}<p><strong>Regla.</strong> {explanation.rule}</p>{/if}
            {#if explanation.examples.length > 0}
                <ul>
                    {#each explanation.examples as example, i (i)}
                        <li>
                            <span lang="en">{example.en}</span>
                            <span class="note">{example.es}</span>
                        </li>
                    {/each}
                </ul>
            {/if}
            {#if explanation.isAnswerAcceptable && !review.isOverridden}
                <p>La IA considera válida tu respuesta.</p>
                {#if onaccept}
                    <button class="button" type="button" onclick={onaccept}>
                        Mi respuesta era correcta
                    </button>
                {/if}
            {/if}
        </div>
    {/if}
{/snippet}

{#if explanation && isCollapsed}
    <details>
        <summary>Ver la explicación</summary>
        {@render body()}
    </details>
{:else if explanation}
    {@render body()}
{:else}
    <AiButton
        label="Explícame por qué"
        busyLabel="Preparando la explicación"
        isPlain={isCollapsed}
        isBusy={request?.state === 'loading'}
        error={request?.state === 'failed' ? request.message : null}
        onclick={() => explanationRequests.ask(review)}
    />
{/if}

<style>
    .body {
        display: grid;
        gap: 0.625rem;
        justify-items: start;
    }
    ul {
        display: grid;
        gap: 0.5rem;
    }
    li > span {
        display: block;
    }
    summary {
        display: list-item;
        width: fit-content;
        padding-block: 0.625rem;
        color: var(--ink);
        font-weight: 600;
        cursor: pointer;
    }
</style>
