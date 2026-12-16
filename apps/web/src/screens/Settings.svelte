<script lang="ts">
    import { onMount, tick, untrack } from 'svelte';
    import { AI_ACTIONS } from '@lp/contracts';
    import ApiKeySection from '../components/ApiKeySection.svelte';
    import ModelOptions from '../components/ModelOptions.svelte';
    import ModelSearch from '../components/ModelSearch.svelte';
    import ModelSelect from '../components/ModelSelect.svelte';
    import SaveStatus from '../components/SaveStatus.svelte';
    import Spinner from '../components/Spinner.svelte';
    import { ApiError, errorMessage } from '../lib/api';
    import { AI_ACTION_NAMES } from '../lib/labels';
    import { chooseDefault, chooseEmbedding, chooseForAction } from '../lib/model-settings';
    import { connection } from '../lib/state/connection.svelte';
    import { settings } from '../lib/state/settings.svelte';

    let heading = $state<HTMLElement>();

    const models = $derived(settings.modelSave?.models);
    const general = $derived(
        models?.chatOptions.find((option) => option.id === models.defaultModel),
    );
    const isUnreachable = $derived(
        settings.loadError instanceof ApiError && settings.loadError.code === 'unreachable',
    );

    onMount(() => void settings.open());

    /** Open from the start when some action already has its own model; then the learner decides. */
    let isPerActionOpen = $state(false);
    let hasDecidedOpen = false;
    $effect(() => {
        if (!models || hasDecidedOpen) return;
        hasDecidedOpen = true;
        isPerActionOpen = Object.values(models.actionModels).some((id) => id !== null);
    });

    // The connection came back by itself while the message was on screen.
    $effect(() => {
        if (connection.sync !== 'synced') return;
        untrack(() => {
            if (settings.status === 'failed') void reload();
        });
    });

    async function reload() {
        await settings.load();
        await tick();
        // The retry button is gone; without this the keyboard would start again from the top.
        if (settings.status === 'ready' && document.activeElement === document.body) {
            heading?.focus({ preventScroll: true });
        }
    }

    function retry() {
        if (settings.isLoading) return;
        void connection.retry();
        void reload();
    }
</script>

<div class="page">
    <div class="title bar">
        <h1 tabindex="-1" bind:this={heading}>Ajustes</h1>
        {#if settings.status === 'ready'}<SaveStatus />{/if}
    </div>

    {#if settings.status === 'ready' && models}
        <ApiKeySection />

        <section>
            <div class="block">
                <h2>Modelos</h2>
                <p>Añade los que quieras usar y después elige cuál hace cada cosa.</p>
            </div>
            <ModelSearch kind="chat" example="haiku, gemini, gpt" />
            <ModelOptions kind="chat" {models} />
        </section>

        <section class="block">
            <h2>Qué modelo usa cada acción</h2>
            <ModelSelect
                kind="chat"
                label="Modelo general"
                options={models.chatOptions}
                value={models.defaultModel}
                onchange={(id) => id && settings.editModels(chooseDefault(id))}
            />
            <details class="per-action" bind:open={isPerActionOpen}>
                <summary>Elegir un modelo para cada acción</summary>
                <div class="actions-list">
                    {#each AI_ACTIONS as action (action)}
                        <ModelSelect
                            kind="chat"
                            label={AI_ACTION_NAMES[action]}
                            options={models.chatOptions}
                            value={models.actionModels[action]}
                            followLabel="Usar el general ({general?.name})"
                            onchange={(id) => settings.editModels(chooseForAction(action, id))}
                        />
                    {/each}
                </div>
            </details>
        </section>

        <section>
            <div class="block">
                <h2>Búsqueda por significado</h2>
                <p>
                    Este modelo reconoce temas y palabras parecidos aunque estén escritos de otra
                    forma. Al cambiarlo, el servidor vuelve a calcular los vectores de todo tu
                    contenido.
                </p>
                <ModelSelect
                    kind="embedding"
                    label="Modelo de búsqueda"
                    options={models.embeddingOptions}
                    value={models.embeddingModel}
                    onchange={(id) => id && settings.editModels(chooseEmbedding(id))}
                />
            </div>
            <ModelSearch kind="embedding" example="embedding, qwen" />
            <ModelOptions kind="embedding" {models} />
        </section>
    {:else if settings.status === 'failed'}
        <div class="block" role="alert">
            {#if isUnreachable}
                <p>
                    Los ajustes se guardan en el servidor y ahora no hay conexión con él. Puedes
                    seguir practicando mientras tanto.
                </p>
            {:else}
                <p>No se pudieron leer los ajustes. {errorMessage(settings.loadError)}</p>
            {/if}
            <button class="button" aria-disabled={settings.isLoading} onclick={retry}>
                {#if settings.isLoading}<Spinner /> Conectando{:else}Intentar de nuevo{/if}
            </button>
        </div>
    {:else}
        <div class="block" role="status"><p class="note loading">Cargando los ajustes</p></div>
    {/if}
</div>

<style>
    /* Always in view: a change made far below still shows whether it was saved. */
    .bar {
        position: sticky;
        z-index: 1;
        top: env(safe-area-inset-top, 0px);
        padding-block: 0.25rem;
        border-bottom: 1px solid var(--line);
        background: linear-gradient(var(--margin-line), var(--margin-line)) no-repeat var(--gutter)
            0 / 1px 100% var(--sheet);
    }
    .page :global(:is(button, input, select, a)) {
        scroll-margin-block: 8rem 5rem;
    }
    section:not(.block) {
        display: grid;
        gap: var(--gap);
    }
    .per-action {
        width: 100%;
        padding-top: 0.25rem;
        border-top: 1px solid var(--line);
    }
    summary {
        width: fit-content;
        padding-block: 0.625rem;
        color: var(--ink);
        font-weight: 600;
        cursor: pointer;
    }
    .actions-list {
        display: grid;
        gap: var(--gap);
        padding-top: 0.5rem;
    }
    /* A quick answer should not flash a message. */
    .loading {
        animation: appear 0s 400ms backwards;
    }
    @keyframes appear {
        from {
            visibility: hidden;
        }
    }
</style>
