<script lang="ts">
    import type { Review } from '@lp/contracts';
    import { buildQuestion } from '@lp/engine';
    import { PARTS_OF_SPEECH } from '../lib/labels';
    import { questionLanguages } from '../lib/question-language';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import ExpectedAnswers from './ExpectedAnswers.svelte';

    let { review }: { review: Review } = $props();
    const languages = $derived(questionLanguages({ ref: review }, knowledge.current));

    /** What told the senses of a word apart when it was asked; exercises carry their own text. */
    const sense = $derived(
        review.itemType === 'sense'
            ? knowledge.current.senses.find((row) => row.id === review.itemId)
            : undefined,
    );
    // An unknown kind would only add noise.
    const pos = $derived(
        sense && sense.partOfSpeech !== 'other' ? PARTS_OF_SPEECH[sense.partOfSpeech] : null,
    );
    const hint = $derived(sense ? buildQuestion(review, knowledge.current)?.hint : null);
</script>

<p class="prompt" lang={languages.prompt}>{review.prompt}</p>
{#if hint}<p class="note">{hint}</p>{/if}
<p>
    <span class="note">Respondiste:</span>
    {#if review.answer}
        <s lang={languages.answer}>{review.answer}</s>
    {:else}
        sin responder
    {/if}
</p>
<div class="expected">
    {#if pos}
        <span class="abbr">
            <span aria-hidden="true">{pos.short}</span>
            <span class="visually-hidden">{pos.name}.</span>
        </span>
    {/if}
    <ExpectedAnswers {review} lang={languages.answer} isCompact />
</div>

<style>
    p {
        overflow-wrap: anywhere;
    }
    .prompt {
        font-size: 1.1875rem;
        font-weight: 700;
        line-height: 1.4;
    }
    s {
        text-decoration-color: var(--bad);
        text-decoration-thickness: 2px;
    }
    .expected {
        position: relative;
    }
    /* In the page margin, as in the vocabulary list, beside the answer it qualifies. */
    .abbr {
        position: absolute;
        top: 0;
        right: calc(100% + var(--inset) + 0.5rem);
        white-space: nowrap;
    }
</style>
