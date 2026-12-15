<script lang="ts">
    import { tick } from 'svelte';
    import type { ModelSettings } from '@lp/contracts';
    import { AI_ACTION_NAMES, list } from '../lib/labels';
    import {
        actionsUsing,
        currentOf,
        optionsOf,
        removeOption,
        type ModelKind,
    } from '../lib/model-settings';
    import { settings } from '../lib/state/settings.svelte';
    import ConfirmInline from './ConfirmInline.svelte';
    import ModelDetails from './ModelDetails.svelte';

    let { kind, models }: { kind: ModelKind; models: ModelSettings } = $props();

    let confirmingId = $state<string | null>(null);
    let heading = $state<HTMLElement>();
    let listElement = $state<HTMLElement>();

    const options = $derived(optionsOf(kind, models));
    const currentId = $derived(currentOf(kind, models));
    const generalName = $derived(
        models.chatOptions.find((option) => option.id === models.defaultModel)?.name ?? '',
    );
    const usedBy = (id: string) => (kind === 'chat' ? actionsUsing(models, id) : []);

    async function remove(id: string) {
        confirmingId = null;
        settings.editModels(removeOption(kind, id));
        await tick();
        heading?.focus();
    }

    async function cancel(index: number) {
        confirmingId = null;
        await tick();
        listElement?.children[index]?.querySelector('button')?.focus();
    }
</script>

<div class="options">
    <div class="block">
        <h3 tabindex="-1" bind:this={heading}>Modelos añadidos</h3>
    </div>
    <ul class="rows" bind:this={listElement}>
        {#each options as model, index (model.id)}
            {@const actions = usedBy(model.id)}
            <li class="block">
                <ModelDetails {kind} {model} />
                {#if model.id === currentId}
                    <p class="note in-use">
                        {kind === 'chat' ? 'Es el modelo general.' : 'Es el que se usa ahora.'}
                        Para quitarlo, elige antes otro.
                    </p>
                {:else if confirmingId === model.id}
                    <div class="in-use">
                        <ConfirmInline
                            confirmLabel="Quitar modelo"
                            onconfirm={() => remove(model.id)}
                            oncancel={() => cancel(index)}
                        >
                            Lo {actions.length === 1 ? 'usa' : 'usan'}
                            {list.format(actions.map((action) => `«${AI_ACTION_NAMES[action]}»`))}.
                            Si lo quitas, {actions.length === 1 ? 'pasará' : 'pasarán'} a usar el modelo
                            general ({generalName}).
                        </ConfirmInline>
                    </div>
                {:else}
                    <button
                        class="button"
                        type="button"
                        aria-label="Quitar: {model.name}"
                        onclick={() =>
                            actions.length > 0 ? (confirmingId = model.id) : remove(model.id)}
                    >
                        Quitar
                    </button>
                {/if}
            </li>
        {/each}
    </ul>
</div>

<style>
    .options {
        display: grid;
        gap: 0.625rem;
    }
    h3 {
        font-size: 1rem;
    }
    h3:focus {
        outline: none;
    }
    li {
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: 0.5rem 0.75rem;
        padding-block: 0.75rem;
    }
    .in-use {
        grid-column: 1 / -1;
    }
</style>
