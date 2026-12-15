<script lang="ts">
    import type { Review } from '@lp/contracts';
    import ExplanationNote from '../components/ExplanationNote.svelte';
    import FieldError from '../components/FieldError.svelte';
    import ReviewAnswer from '../components/ReviewAnswer.svelte';
    import { startLesson } from '../lib/lessons';
    import {
        groupMistakes,
        overrideReview,
        reviewToExplain,
        type MistakeGroup,
    } from '../lib/mistakes';
    import { href } from '../lib/route';
    import { knowledge } from '../lib/state/knowledge.svelte';

    const PAGE_SIZE = 50;
    let limit = $state(PAGE_SIZE);
    let hasNothingLeft = $state(false);

    const groups = $derived(groupMistakes(knowledge.current.reviews));
    const pending = $derived(groups.filter((group) => !group.isRecovered));
    const recovered = $derived(groups.filter((group) => group.isRecovered));
    let acceptError = $state<string | null>(null);
    let heading = $state<HTMLElement>();

    async function accept(review: Review) {
        acceptError = null;
        try {
            await knowledge.save({ reviews: [overrideReview(review)] });
            // The button goes away with its mistake.
            heading?.focus({ preventScroll: true });
        } catch {
            acceptError = review.id;
        }
    }

    async function practise() {
        hasNothingLeft = !(await startLesson('mistakes', 'Errores'));
    }
</script>

{#snippet list(items: MistakeGroup[])}
    <ul class="rows">
        {#each items as group (group.key)}
            {@const explained = reviewToExplain(group, knowledge.current.explanations)}
            <li class="in-margin">
                <span class="times">
                    {#if group.answers.length > 1}
                        <span aria-hidden="true">×{group.answers.length}</span>
                        <span class="visually-hidden">{group.answers.length} veces</span>
                    {/if}
                </span>
                <div class="item">
                    <ReviewAnswer review={group.answers[0]} />
                    <ExplanationNote
                        review={explained}
                        onaccept={() => accept(explained)}
                        isCollapsed
                    />
                    {#if acceptError === explained.id}
                        <FieldError message="No se pudo guardar en este dispositivo." />
                    {/if}
                </div>
            </li>
        {/each}
    </ul>
{/snippet}

<div class="page">
    <div class="title">
        <h1 tabindex="-1" bind:this={heading}>Errores</h1>
        {#if pending.length > 0}
            <button class="button primary" onclick={practise}>Practicar errores</button>
        {/if}
    </div>
    {#if hasNothingLeft}
        <div class="block">
            <FieldError message="Las palabras de estos errores ya no están en tu vocabulario." />
        </div>
    {/if}

    {#if groups.length === 0}
        <div class="block">
            <p>
                Cuando falles una respuesta la verás aquí, con la solución y una explicación si la
                pides.
            </p>
            <a class="button" href={href.home}>Ir a practicar</a>
        </div>
    {:else}
        <section>
            {#if pending.length > 0}
                {@render list(pending.slice(0, limit))}
                {#if pending.length > limit}
                    <div class="block">
                        <button class="button" onclick={() => (limit += PAGE_SIZE)}>
                            Mostrar más
                        </button>
                    </div>
                {/if}
            {:else}
                <div class="block"><p>No tienes errores pendientes.</p></div>
            {/if}
        </section>
        {#if recovered.length > 0}
            <section>
                <div class="block">
                    <h2>Ya superados</h2>
                    <p class="note">Los fallaste alguna vez y después acertaste.</p>
                </div>
                {@render list(recovered.slice(0, PAGE_SIZE))}
            </section>
        {/if}
    {/if}
</div>

<style>
    section {
        display: grid;
        gap: var(--gap);
    }
    li {
        padding-block: 0.875rem;
    }
    .item {
        display: grid;
        gap: 0.375rem;
    }
    .times {
        color: var(--bad);
        font-weight: 700;
        line-height: 1.75;
        font-variant-numeric: tabular-nums;
    }
</style>
