<script lang="ts">
    import type { ModelOption } from '@lp/contracts';
    import { matchesWords } from '../lib/combobox';
    import { plural } from '../lib/labels';
    import type { ModelKind } from '../lib/model-settings';
    import Combobox from './Combobox.svelte';
    import Icon from './Icon.svelte';
    import ModelChoice from './ModelChoice.svelte';

    interface Props {
        kind: ModelKind;
        label: string;
        options: ModelOption[];
        /** Null follows the general model, only where `followLabel` offers it. */
        value: string | null;
        followLabel?: string;
        onchange: (id: string | null) => void;
    }
    let { kind, label, options, value, followLabel, onchange }: Props = $props();

    const uid = $props.id();
    let query = $state('');

    const choices = $derived([
        ...(followLabel ? [{ id: '', name: followLabel, model: null }] : []),
        ...options.map((model) => ({ id: model.id, name: model.name, model })),
    ]);
    const chosenId = $derived(value ?? '');
    const found = $derived(
        choices.filter((choice) => matchesWords(query, [choice.name, choice.id])),
    );
    const isEmpty = $derived(found.length === 0);
</script>

<div class="field">
    <label for={uid}>{label}</label>
    <Combobox
        id={uid}
        enterkeyhint="done"
        listLabel={label}
        options={found}
        chosenText={choices.find((choice) => choice.id === chosenId)?.name ?? ''}
        bind:query
        isSelected={(id) => id === chosenId}
        announcement={isEmpty
            ? 'Ningún modelo añadido coincide.'
            : query.trim()
              ? plural(found.length, 'opción', 'opciones')
              : ''}
        onchoose={({ id }) => onchange(id || null)}
    >
        {#snippet header()}
            <p class="note">
                {isEmpty ? 'Ningún modelo añadido coincide.' : 'Precios por millón de tokens'}
            </p>
        {/snippet}
        {#snippet option({ name, model }, isSelected)}
            <ModelChoice {kind} model={model ?? { name }} {query}>
                {#if isSelected}<span class="chosen"><Icon name="check" /></span>{/if}
            </ModelChoice>
        {/snippet}
    </Combobox>
</div>

<style>
    .chosen {
        flex: none;
        height: 1.25rem;
        color: var(--ink);
    }
    @media (min-width: 48rem) {
        .field {
            grid-template-columns: 12rem minmax(0, 1fr);
            align-items: center;
            gap: 1rem;
            max-width: 100%;
        }
    }
</style>
