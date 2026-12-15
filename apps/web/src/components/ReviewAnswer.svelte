<script lang="ts">
    import type { Review } from '@lp/contracts';
    import { questionLanguages } from '../lib/question-language';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import ExpectedAnswers from './ExpectedAnswers.svelte';

    let { review }: { review: Review } = $props();
    const languages = $derived(questionLanguages({ ref: review }, knowledge.current));
</script>

<p class="prompt" lang={languages.prompt}>{review.prompt}</p>
<p>
    <span class="note">Respondiste:</span>
    {#if review.answer}
        <s lang={languages.answer}>{review.answer}</s>
    {:else}
        nada
    {/if}
</p>
<ExpectedAnswers {review} lang={languages.answer} isCompact />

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
</style>
