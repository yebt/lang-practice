<script lang="ts">
    import type { GenerationKind } from '@lp/contracts';
    import { computeCoverage, conceptMastery } from '@lp/engine';
    import AiButton from '../components/AiButton.svelte';
    import CoverageStrip from '../components/CoverageStrip.svelte';
    import FieldError from '../components/FieldError.svelte';
    import KindChoice from '../components/KindChoice.svelte';
    import { errorMessage } from '../lib/api';
    import { percent, plural } from '../lib/labels';
    import { href } from '../lib/route';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import { notices } from '../lib/state/notice.svelte';
    import { router } from '../lib/state/router.svelte';
    import { resolveTopic } from '../lib/topic-tasks';

    let query = $state('');
    let kind = $state<GenerationKind>('lesson');
    let running = $state.raw<AbortController | null>(null);
    let queryError = $state<string | null>(null);
    let aiError = $state<string | null>(null);
    let queryInput = $state<HTMLInputElement>();

    const k = $derived(knowledge.current);
    const topics = $derived.by(() => {
        const mastery = conceptMastery(k);
        return k.topics
            .toSorted((a, b) => a.name.localeCompare(b.name, 'es'))
            .map((topic) => {
                const concepts = k.concepts.filter((concept) => concept.topicId === topic.id);
                const known = concepts.reduce((sum, row) => sum + (mastery.get(row.id) ?? 0), 0);
                return {
                    topic,
                    wordCount: k.senses.filter((row) => row.topicIds.includes(topic.id)).length,
                    exerciseCount: k.exercises.filter((row) => row.topicIds.includes(topic.id))
                        .length,
                    mastery: concepts.length > 0 ? known / concepts.length : null,
                    coverage: concepts.length > 0 ? computeCoverage(topic.id, 'lesson', k) : null,
                };
            });
    });

    async function prepare(event: SubmitEvent) {
        event.preventDefault();
        aiError = null;
        queryError = query.trim() ? null : 'Escribe el tema que quieres practicar.';
        if (queryError) {
            queryInput?.focus();
            return;
        }
        const request = new AbortController();
        running = request;
        try {
            const { topic, match } = await resolveTopic(query.trim(), kind, request.signal);
            if (match === 'semantic') {
                notices.show({ message: `Ya tenías un tema muy parecido: «${topic.name}».` });
            }
            if (router.current.screen === 'topics') router.go(href.topic(topic.id, kind));
        } catch (error) {
            if (!request.signal.aborted) aiError = errorMessage(error);
        } finally {
            running = null;
        }
    }
</script>

<div class="page">
    <div class="title"><h1 tabindex="-1">Temas</h1></div>

    <form class="block" novalidate onsubmit={prepare}>
        <div class="field">
            <label for="topic-query">¿Qué quieres practicar?</label>
            <input
                id="topic-query"
                type="text"
                maxlength="200"
                autocomplete="off"
                enterkeyhint="go"
                bind:this={queryInput}
                bind:value={query}
                oninput={() => (queryError = null)}
                aria-invalid={Boolean(queryError)}
                aria-describedby="topic-help topic-error"
            />
            <p class="note" id="topic-help">Por ejemplo: verbo to be, comida, hablar del pasado.</p>
            <FieldError id="topic-error" message={queryError} />
        </div>
        <KindChoice legend="¿Qué preparamos?" bind:value={kind} />
        <AiButton
            type="submit"
            isPrimary
            label="Preparar tema"
            busyLabel="Preparando el tema"
            isBusy={running !== null}
            error={aiError}
            oncancel={() => running?.abort()}
        />
        <p class="note">
            ¿Tienes contenido hecho con otra IA? <a href={href.import}>Impórtalo</a>
        </p>
    </form>

    <section>
        <div class="block"><h2>Tus temas</h2></div>
        {#if topics.length === 0}
            <div class="block">
                <p>Aún no tienes ninguno. También puedes crear uno al añadir una palabra.</p>
            </div>
        {:else}
            <ul class="rows">
                {#each topics as { topic, wordCount, exerciseCount, mastery, coverage } (topic.id)}
                    <li class="block">
                        <div>
                            <a class="name" href={href.topic(topic.id)}>{topic.name}</a>
                            <p class="note">
                                {plural(wordCount, 'significado', 'significados')},
                                {plural(exerciseCount, 'ejercicio', 'ejercicios')}{mastery === null
                                    ? ''
                                    : `, dominio ${percent(mastery)}`}
                            </p>
                        </div>
                        {#if coverage}<CoverageStrip {coverage} />{/if}
                    </li>
                {/each}
            </ul>
        {/if}
    </section>
</div>

<style>
    form {
        gap: 1.25rem;
    }
    section {
        display: grid;
        gap: var(--gap);
    }
    li {
        gap: 0.625rem;
        padding-block: 0.625rem 1rem;
    }
    .name {
        display: inline-block;
        padding-block: 0.625rem;
        font-size: var(--size-l);
        font-weight: 600;
        line-height: 1.3;
        overflow-wrap: anywhere;
    }
</style>
