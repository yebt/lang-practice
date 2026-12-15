<script lang="ts">
    import { onDestroy } from 'svelte';
    import { api, errorMessage } from '../lib/api';
    import { plural } from '../lib/labels';
    import { createModelSearch, type SearchView } from '../lib/model-search';
    import { addOption, MAX_OPTIONS, optionsOf, type ModelKind } from '../lib/model-settings';
    import { settings } from '../lib/state/settings.svelte';
    import Combobox from './Combobox.svelte';
    import FieldError from './FieldError.svelte';
    import Icon from './Icon.svelte';
    import ModelChoice from './ModelChoice.svelte';
    import Spinner from './Spinner.svelte';

    let { kind, example }: { kind: ModelKind; example: string } = $props();

    const uid = $props.id();
    let query = $state('');
    let view = $state.raw<SearchView>({ status: 'idle' });

    const search = createModelSearch(
        // `kind` is fixed for each search box.
        async (q, signal) => (await api.searchModels({ kind, q }, signal)).models,
        (next) => (view = next),
    );
    onDestroy(search.stop);

    const options = $derived(settings.modelSave ? optionsOf(kind, settings.modelSave.models) : []);
    const addedIds = $derived(new Set(options.map((option) => option.id)));
    const isFull = $derived(options.length >= MAX_OPTIONS[kind]);
    const models = $derived(
        view.status === 'loading' || view.status === 'found' ? view.models : [],
    );
    const limitMessage = $derived(
        isFull && models.length > 0
            ? `Ya tienes ${MAX_OPTIONS[kind]} modelos. Quita alguno para añadir otro.`
            : '',
    );
    const summary = $derived.by(() => {
        if (view.status === 'loading') return 'Buscando modelos';
        if (view.status !== 'found') return '';
        if (models.length === 0) return 'Ningún modelo coincide. Prueba con otro nombre.';
        return query.trim()
            ? plural(models.length, 'modelo encontrado', 'modelos encontrados')
            : plural(models.length, 'modelo reciente', 'modelos recientes');
    });
    const announcement = $derived(
        view.status === 'failed'
            ? errorMessage(view.error)
            : [summary, limitMessage].filter(Boolean).join('. '),
    );

    function retry() {
        // The button is about to disappear, and the focus with it.
        document.getElementById(uid)?.focus();
        search.now(query);
    }
</script>

<div class="block" role="search">
    <div class="field">
        <label for={uid}>Buscar un modelo para añadir</label>
        <Combobox
            id={uid}
            describedBy="{uid}-help"
            enterkeyhint="search"
            listLabel="Resultados de la búsqueda"
            options={models}
            bind:query
            isSelected={(id) => addedIds.has(id)}
            isDisabled={(id) => isFull || addedIds.has(id)}
            {announcement}
            onopen={() => {
                if (view.status === 'idle' || view.status === 'failed') search.now(query);
            }}
            ontype={() => search.type(query)}
            onenter={() => search.now(query)}
            onchoose={(model) => settings.editModels(addOption(kind, model))}
        >
            {#snippet header()}
                {#if view.status === 'failed'}
                    <div class="failure">
                        <FieldError message={errorMessage(view.error)} />
                        <button class="button" type="button" onclick={retry}>
                            Buscar de nuevo
                        </button>
                    </div>
                {:else}
                    <p class="note summary">
                        <span class="count">
                            {#if view.status === 'loading'}<Spinner />{/if}
                            {summary}
                        </span>
                        {#if view.status === 'found' && models.length > 0}
                            <span>Precios por millón de tokens</span>
                        {/if}
                    </p>
                    <FieldError message={limitMessage} />
                {/if}
            {/snippet}
            {#snippet option(model, isAdded)}
                <ModelChoice {kind} {model} {query}>
                    {#if isAdded}
                        <span class="added"><Icon name="check" size={18} /> Añadido</span>
                    {:else if !isFull}
                        <span class="add"><Icon name="plus" /></span>
                    {/if}
                </ModelChoice>
            {/snippet}
        </Combobox>
        <p class="note" id="{uid}-help">Por ejemplo: {example}.</p>
    </div>
</div>

<style>
    .failure {
        display: grid;
        justify-items: start;
        gap: 0.5rem;
        padding-block: 0.25rem;
    }
    .summary {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        column-gap: 1rem;
        max-width: none;
    }
    .count {
        display: flex;
        align-items: center;
        gap: 0.5rem;
    }
    .add,
    .added {
        flex: none;
        display: flex;
        align-items: center;
        gap: 0.25rem;
        color: var(--ink);
    }
    .added {
        color: var(--good);
        font-size: var(--size-s);
        font-weight: 600;
    }
</style>
