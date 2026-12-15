<script lang="ts">
    import type { Review } from '@lp/contracts';
    import { describeExpected } from '../lib/expected-answers';

    interface Props {
        review: Review;
        lang: string | null;
        /** For lists, where the answer must not stand out so much. */
        isCompact?: boolean;
    }
    let { review, lang, isCompact = false }: Props = $props();
    const label = $derived(isCompact ? 'note' : 'label');

    const view = $derived(
        describeExpected(review.expected, review.verdict === 'correct' ? review.answer : null),
    );
</script>

{#if view.main}
    <p>
        <span class={label}>{view.isPlural ? 'Respuestas correctas:' : 'Respuesta correcta:'}</span>
        <strong class={{ large: !isCompact }} {lang}>{view.main}</strong>
    </p>
{/if}
{#if view.others.length === 1}
    <p><span class={label}>También vale:</span> <span {lang}>{view.others[0]}</span></p>
{:else if view.others.length > 1}
    <div>
        <p class={label}>También vale:</p>
        <ul {lang}>
            {#each view.others as other (other)}<li>{other}</li>{/each}
        </ul>
    </div>
{/if}

<style>
    p,
    li {
        overflow-wrap: anywhere;
    }
    /* The feedback colours its text; only its heading should have it. */
    .label,
    [lang] {
        color: var(--text);
    }
    .large {
        font-size: var(--size-l);
    }
</style>
