<script lang="ts">
    import type { Snippet } from 'svelte';
    import type { ModelOption } from '@lp/contracts';
    import { highlight } from '../lib/combobox';
    import { isFree, modelFacts } from '../lib/labels';
    import type { ModelKind } from '../lib/model-settings';

    interface Props {
        kind: ModelKind;
        /** Only a name when it stands for another model. */
        model: ModelOption | { name: string };
        query: string;
        /** What marks it as chosen. */
        children?: Snippet;
    }
    let { kind, model, query, children }: Props = $props();
</script>

{#snippet marked(text: string)}
    {#each highlight(text, query) as part, i (i)}
        {#if part.isMatch}<mark>{part.text}</mark>{:else}{part.text}{/if}
    {/each}
{/snippet}

<div class="model">
    <p class="name">
        <span>{@render marked(model.name)}</span>
        {@render children?.()}
    </p>
    {#if 'id' in model}
        <p class="note">{@render marked(model.id)}</p>
        <p class={['note facts', { 'is-free': isFree(kind, model) }]}>
            {#each modelFacts(kind, model) as fact (fact)}<span>{fact}</span>{/each}
        </p>
    {/if}
</div>

<style>
    .model {
        overflow-wrap: anywhere;
    }
    p {
        max-width: none;
        text-wrap: wrap;
    }
    .name {
        display: flex;
        justify-content: space-between;
        gap: 0.75rem;
        font-weight: 600;
        line-height: 1.35;
    }
    .name > span {
        min-width: 0;
    }
    .facts {
        display: flex;
        flex-wrap: wrap;
        column-gap: 0.875rem;
        font-variant-numeric: tabular-nums;
    }
    .is-free > :first-child {
        padding-inline: 0.375rem;
        border-radius: 3px;
        background: var(--good-bg);
        color: var(--good);
        font-weight: 600;
    }
    mark {
        background: var(--marker);
        color: var(--text);
    }
</style>
