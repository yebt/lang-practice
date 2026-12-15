<script lang="ts">
    import { onDestroy } from 'svelte';
    import { api, errorMessage } from '../lib/api';
    import { plural } from '../lib/labels';
    import { createModelSearch, type SearchView } from '../lib/model-search';
    import { addOption, MAX_OPTIONS, optionsOf, type ModelKind } from '../lib/model-settings';
    import { settings } from '../lib/state/settings.svelte';
    import FieldError from './FieldError.svelte';
    import ModelDetails from './ModelDetails.svelte';

    let { kind, example }: { kind: ModelKind; example: string } = $props();

    const PAGE_SIZE = 6;
    const uid = $props.id();
    let query = $state('');
    let limit = $state(PAGE_SIZE);
    let view = $state.raw<SearchView>({ status: 'idle' });

    const search = createModelSearch(
        // `kind` is fixed for each search box.
        async (q, signal) => (await api.searchModels({ kind, q }, signal)).models,
        (next) => {
            view = next;
            if (next.status === 'found') limit = PAGE_SIZE;
        },
    );
    onDestroy(search.stop);

    const options = $derived(settings.modelSave ? optionsOf(kind, settings.modelSave.models) : []);
    const addedIds = $derived(new Set(options.map((option) => option.id)));
    const isFull = $derived(options.length >= MAX_OPTIONS[kind]);
    const models = $derived(
        view.status === 'loading' || view.status === 'found' ? view.models : [],
    );
    const summary = $derived.by(() => {
        if (view.status === 'loading') return 'Buscando modelos';
        if (view.status !== 'found') return '';
        return models.length === 0
            ? 'Ningún modelo coincide. Prueba con otro nombre.'
            : plural(models.length, 'modelo encontrado', 'modelos encontrados');
    });
</script>

<form
    class="block"
    role="search"
    novalidate
    onsubmit={(event) => {
        event.preventDefault();
        search.now(query);
    }}
>
    <div class="field">
        <label for="{uid}-query">Buscar un modelo para añadir</label>
        <input
            id="{uid}-query"
            type="search"
            maxlength="100"
            enterkeyhint="search"
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck="false"
            bind:value={query}
            oninput={() => search.type(query)}
            aria-describedby="{uid}-help"
        />
        <p class="note" id="{uid}-help">Por ejemplo: {example}.</p>
    </div>
    <div role="status">
        {#if summary}<p class="note">{summary}</p>{/if}
        {#if view.status === 'failed'}
            <FieldError message={errorMessage(view.error)} />
        {:else if isFull && models.length > 0}
            <FieldError
                message="Ya tienes {MAX_OPTIONS[kind]} modelos. Quita alguno para añadir otro."
            />
        {/if}
    </div>
    {#if view.status === 'failed'}
        <button class="button">Buscar de nuevo</button>
    {/if}
</form>

{#if models.length > 0}
    <ul class="rows" aria-label="Resultados de la búsqueda">
        {#each models.slice(0, limit) as model (model.id)}
            {@const isAdded = addedIds.has(model.id)}
            <li class="block">
                <ModelDetails {kind} {model} />
                <!-- It stays enabled for focus once added, so the keyboard keeps its place. -->
                <button
                    class={['button', { added: isAdded }]}
                    type="button"
                    aria-label="{isAdded ? 'Añadido' : 'Añadir'}: {model.name}"
                    aria-disabled={isAdded || isFull}
                    onclick={() => settings.editModels(addOption(kind, model))}
                >
                    {isAdded ? 'Añadido' : 'Añadir'}
                </button>
            </li>
        {/each}
    </ul>
    {#if models.length > limit}
        <div class="block">
            <button class="button" type="button" onclick={() => (limit = models.length)}>
                Mostrar {models.length - limit} más
            </button>
        </div>
    {/if}
{/if}

<style>
    form {
        gap: 0.625rem;
    }
    li {
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: 0.75rem;
        padding-block: 0.75rem;
    }
    li .button {
        min-width: 5.75rem;
    }
    .added {
        border-color: transparent;
        background: none;
        color: var(--text-soft);
        cursor: default;
    }
</style>
