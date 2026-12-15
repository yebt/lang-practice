<script lang="ts">
    import type { Sense } from '@lp/contracts';
    import { normalizeAnswer } from '@lp/engine';
    import Icon from '../components/Icon.svelte';
    import { PART_OF_SPEECH_OPTIONS, PARTS_OF_SPEECH, plural } from '../lib/labels';
    import { href } from '../lib/route';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import { router } from '../lib/state/router.svelte';
    import { vocabularyView } from '../lib/state/vocabulary-view.svelte';

    let { topicId }: { topicId: string | null } = $props();

    const PAGE_SIZE = 100;
    let limit = $state(PAGE_SIZE);

    const k = $derived(knowledge.current);
    const topics = $derived(k.topics.toSorted((a, b) => a.name.localeCompare(b.name, 'es')));

    /** Newest first; search text is prepared once, not on every keystroke. */
    const all = $derived.by(() => {
        const byEntry = Map.groupBy(k.senses, (sense) => sense.entryId);
        return k.entries
            .toSorted((a, b) => b.createdAt - a.createdAt)
            .map((entry) => {
                const senses = byEntry.get(entry.id) ?? [];
                const texts = [entry.english, ...senses.flatMap((sense) => sense.translations)];
                return { entry, senses, haystack: texts.map(normalizeAnswer).join('\n') };
            });
    });
    const found = $derived.by(() => {
        const needle = normalizeAnswer(vocabularyView.search);
        const partOfSpeech = vocabularyView.partOfSpeech;
        const fits = (sense: Sense) =>
            (!topicId || sense.topicIds.includes(topicId)) &&
            (!partOfSpeech || sense.partOfSpeech === partOfSpeech);
        const isFiltered = Boolean(topicId || partOfSpeech);
        return all.filter(
            (row) => row.haystack.includes(needle) && (!isFiltered || row.senses.some(fits)),
        );
    });

    function clearFilters() {
        vocabularyView.search = '';
        vocabularyView.partOfSpeech = '';
        router.go(href.vocabulary(), { isReplace: true });
    }
</script>

<div class="page">
    <div class="title">
        <h1 tabindex="-1">Vocabulario</h1>
        <a class="button primary" href={href.newEntry}><Icon name="plus" /> Añadir</a>
    </div>

    {#if all.length === 0}
        <div class="block">
            <p>
                Aquí verás tus palabras y frases. Cada una puede tener varios significados, como
                <span lang="en">call</span>: «llamada» y «llamar».
            </p>
            <p class="note">
                ¿Ya tienes una lista? <a href={href.import}>Impórtala</a>
            </p>
        </div>
    {:else}
        <div class="list">
            <div class="block filters">
                <div class="field">
                    <label for="search">Buscar</label>
                    <input
                        id="search"
                        type="search"
                        enterkeyhint="search"
                        autocomplete="off"
                        autocapitalize="off"
                        spellcheck="false"
                        bind:value={vocabularyView.search}
                    />
                </div>
                <div class="pair">
                    <div class="field">
                        <label for="filter-topic">Tema</label>
                        <select
                            id="filter-topic"
                            value={topicId ?? ''}
                            onchange={(event) =>
                                router.go(href.vocabulary(event.currentTarget.value), {
                                    isReplace: true,
                                })}
                        >
                            <option value="">Todos</option>
                            {#each topics as topic (topic.id)}
                                <option value={topic.id}>{topic.name}</option>
                            {/each}
                        </select>
                    </div>
                    <div class="field">
                        <label for="filter-pos">Tipo</label>
                        <select id="filter-pos" bind:value={vocabularyView.partOfSpeech}>
                            <option value="">Todos</option>
                            {#each PART_OF_SPEECH_OPTIONS as [value, { name }] (value)}
                                <option {value}>{name}</option>
                            {/each}
                        </select>
                    </div>
                </div>
                <p class="note" role="status">
                    {found.length === all.length
                        ? plural(all.length, 'entrada', 'entradas')
                        : `${found.length} de ${plural(all.length, 'entrada', 'entradas')}`}
                </p>
                <p class="note"><a href={href.import}>Importar una lista de palabras</a></p>
            </div>

            {#if found.length === 0}
                <div class="block">
                    <p>Ninguna palabra coincide con la búsqueda.</p>
                    <button class="button" onclick={clearFilters}>Quitar filtros</button>
                </div>
            {:else}
                <ul class="rows">
                    {#each found.slice(0, limit) as { entry, senses } (entry.id)}
                        <li>
                            <a href={href.entry(entry.id)} onclick={vocabularyView.saveScroll}>
                                <span class="in-margin">
                                    <span></span>
                                    <span class="word" lang="en">{entry.english}</span>
                                </span>
                                {#each senses as sense (sense.id)}
                                    {@const pos = PARTS_OF_SPEECH[sense.partOfSpeech]}
                                    <span class="in-margin">
                                        <span class="abbr">
                                            <span aria-hidden="true">{pos.short}</span>
                                            <span class="visually-hidden">{pos.name}:</span>
                                        </span>
                                        <span>{sense.translations.join(', ')}</span>
                                    </span>
                                {/each}
                            </a>
                        </li>
                    {/each}
                </ul>
                {#if found.length > limit}
                    <div class="block">
                        <button class="button" onclick={() => (limit += PAGE_SIZE)}>
                            Mostrar más
                        </button>
                    </div>
                {/if}
            {/if}
        </div>
    {/if}
</div>

<style>
    .list {
        display: grid;
        gap: var(--gap-group);
    }
    .pair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.75rem;
        width: 100%;
        max-width: 34rem;
    }
    li a {
        display: block;
        padding-block: 0.625rem 0.75rem;
        color: inherit;
        text-decoration: none;
    }
    li a:focus-visible {
        outline-offset: -3px;
    }
    li a:active {
        background: var(--line);
    }
    .word {
        font-size: 1.1875rem;
        font-weight: 700;
        line-height: 1.4;
        overflow-wrap: anywhere;
    }
    @media (hover: hover) and (pointer: fine) {
        li a:hover .word {
            color: var(--ink);
            text-decoration: underline;
            text-underline-offset: 0.2em;
        }
    }
</style>
