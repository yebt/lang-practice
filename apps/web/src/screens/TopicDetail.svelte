<script lang="ts">
    import { untrack } from 'svelte';
    import { DIFFICULTIES, type Lesson } from '@lp/contracts';
    import { conceptMastery } from '@lp/engine';
    import FieldError from '../components/FieldError.svelte';
    import Icon from '../components/Icon.svelte';
    import { orderConcepts } from '../lib/concepts';
    import { compactPercent, DIFFICULTY_NAMES, percent, plural } from '../lib/labels';
    import { repeatLesson, startLesson } from '../lib/lessons';
    import { lessonResult } from '../lib/practice-session';
    import { isPendingOrder } from '../lib/queue/polling';
    import { activeSummary } from '../lib/queue/view';
    import { href } from '../lib/route';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import { orders } from '../lib/state/orders.svelte';

    let { topicId }: { topicId: string } = $props();

    const LESSONS_SHOWN = 5;
    const WORDS_SHOWN = 5;

    let hasNothingToPractise = $state(false);
    let isShowingAllLessons = $state(false);

    const k = $derived(knowledge.current);
    const topic = $derived(k.topics.find((row) => row.id === topicId));
    const concepts = $derived.by(() => {
        const mastery = conceptMastery(k);
        return orderConcepts(k.concepts.filter((concept) => concept.topicId === topicId)).map(
            (concept) => ({ concept, mastery: mastery.get(concept.id) ?? 0 }),
        );
    });
    const mastery = $derived(
        concepts.length === 0
            ? null
            : concepts.reduce((sum, row) => sum + row.mastery, 0) / concepts.length,
    );
    const levels = $derived(
        DIFFICULTIES.map((difficulty) => ({
            difficulty,
            rows: concepts.filter(({ concept }) => concept.difficulty === difficulty),
        })),
    );
    const words = $derived.by(() => {
        const senses = k.senses.filter((row) => row.topicIds.includes(topicId));
        const entries = new Map(k.entries.map((entry) => [entry.id, entry]));
        return senses
            .toSorted((a, b) => b.createdAt - a.createdAt)
            .map((sense) => ({
                sense,
                english: entries.get(sense.entryId)?.english ?? '',
            }));
    });
    const lessons = $derived(
        k.lessons
            .filter((lesson) => lesson.topicId === topicId)
            .sort((a, b) => b.createdAt - a.createdAt)
            .map((lesson) => ({
                lesson,
                answered: lessonResult(
                    lesson.items,
                    k.reviews.filter((review) => review.lessonId === lesson.id),
                ).answered,
            })),
    );
    const finishedCount = $derived(lessons.filter(({ lesson }) => lesson.completedAt).length);
    const shownLessons = $derived(isShowingAllLessons ? lessons : lessons.slice(0, LESSONS_SHOWN));
    const topicOrders = $derived(orders.server.filter((order) => order.topic.id === topicId));
    const preparing = $derived(activeSummary(topicOrders.filter(isPendingOrder)));
    const activeOrderId = $derived(topicOrders.find(isPendingOrder)?.id);

    // Whatever was prepared for this topic is seen once the topic is open.
    $effect(() => {
        const list = topicOrders;
        untrack(() => orders.markEndedSeen(list));
    });

    const finishedOn = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });

    async function practise() {
        if (topic) hasNothingToPractise = !(await startLesson('topic', topic.name, topicId));
    }
    const repeat = (lesson: Lesson) => repeatLesson(lesson);
</script>

<div class="page">
    <div class="title">
        <a class="back" href={href.topics} aria-label="Volver a los temas">
            <Icon name="back" size={22} />
        </a>
        <h1 tabindex="-1">{topic?.name ?? 'Tema no encontrado'}</h1>
        {#if topic}
            <a class="button plain" href={href.prepare(topicId)}>Preparar contenido</a>
        {/if}
    </div>

    {#if !topic}
        <div class="block"><a class="button" href={href.topics}>Ver los temas</a></div>
    {:else}
        <section class="block" aria-label="Progreso">
            <p>
                {#if mastery !== null}Dominas el {percent(mastery)} ·{/if}
                {plural(words.length, 'palabra', 'palabras')} ·
                {lessons.length === 0
                    ? 'sin lecciones'
                    : `${finishedCount} de ${plural(lessons.length, 'lección terminada', 'lecciones terminadas')}`}
            </p>
            <button class="button primary" onclick={practise}>Practicar este tema</button>
            {#if hasNothingToPractise}
                <FieldError message="Este tema todavía no tiene palabras ni ejercicios." />
            {/if}
            {#if preparing}
                <p class="note">
                    {preparing} · <a href={href.orders(activeOrderId)}>Ver pedido</a>
                </p>
            {/if}
        </section>

        <!-- Proposals for this topic (C5) go here, shown only while some are pending. -->

        <section aria-labelledby="plan-title">
            <div class="block heading">
                <h2 id="plan-title">Plan del tema</h2>
                <!-- Reserved: «Pedir cambios» (C5). -->
            </div>
            {#if concepts.length === 0}
                <div class="block">
                    <p>
                        Este tema aún no tiene plan. <a href={href.prepare(topicId)}>Prepáralo</a>
                    </p>
                </div>
            {:else}
                <p class="block note">El porcentaje indica cuánto dominas cada punto.</p>
                {#each levels as { difficulty, rows } (difficulty)}
                    <div class="level">
                        <h3 class="block">{DIFFICULTY_NAMES[difficulty]}</h3>
                        {#if rows.length === 0}
                            <p class="block note">El plan no tiene puntos de este nivel.</p>
                        {:else}
                            <ul class="rows">
                                {#each rows as { concept, mastery: known } (concept.id)}
                                    <li class="in-margin concept">
                                        <span class="figure">{compactPercent(known)}</span>
                                        <div class="concept-row">
                                            <span>{concept.label}</span>
                                            <!-- Reserved: a «⋯» menu with Editar and Quitar (C5). -->
                                            <span class="slot"></span>
                                        </div>
                                    </li>
                                {/each}
                            </ul>
                        {/if}
                    </div>
                {/each}
            {/if}
        </section>

        <section aria-labelledby="lessons-title">
            <div class="block"><h2 id="lessons-title">Lecciones</h2></div>
            {#if lessons.length === 0}
                <p class="block note">Sin lecciones todavía.</p>
            {:else}
                <ul class="rows">
                    {#each shownLessons as { lesson, answered } (lesson.id)}
                        <li class="in-margin lesson">
                            <span class="figure">
                                {#if lesson.completedAt}
                                    <span class="done"><Icon name="check" size={18} /></span>
                                    <span class="visually-hidden">Terminada:</span>
                                {/if}
                            </span>
                            <div class="lesson-row">
                                <span class="lesson-title" id="lesson-{lesson.id}">
                                    {lesson.title}
                                    <span class="note">
                                        {lesson.completedAt
                                            ? `Terminada el ${finishedOn.format(lesson.completedAt)}`
                                            : `${answered} de ${lesson.items.length}`}
                                    </span>
                                </span>
                                {#if lesson.completedAt}
                                    <button
                                        class="button plain"
                                        aria-describedby="lesson-{lesson.id}"
                                        onclick={() => repeat(lesson)}
                                    >
                                        Repetir
                                    </button>
                                {:else}
                                    <a
                                        class="button plain"
                                        href={href.practice(lesson.id)}
                                        aria-describedby="lesson-{lesson.id}"
                                    >
                                        {answered > 0 ? 'Seguir' : 'Empezar'}
                                    </a>
                                {/if}
                            </div>
                        </li>
                    {/each}
                </ul>
                {#if lessons.length > LESSONS_SHOWN && !isShowingAllLessons}
                    <div class="block">
                        <button class="button plain" onclick={() => (isShowingAllLessons = true)}>
                            Ver todas ({lessons.length})
                        </button>
                    </div>
                {/if}
            {/if}
        </section>

        <section aria-labelledby="words-title">
            <div class="block"><h2 id="words-title">Palabras</h2></div>
            {#if words.length === 0}
                <p class="block note">Sin palabras todavía.</p>
            {:else}
                <ul class="rows">
                    {#each words.slice(0, WORDS_SHOWN) as { sense, english } (sense.id)}
                        <li class="block word">
                            <span lang="en">{english}</span>
                            <span class="note">{sense.translations.join(', ')}</span>
                        </li>
                    {/each}
                </ul>
                <div class="block">
                    <a href={href.vocabulary(topicId)}>
                        {words.length === 1 ? 'Ver la palabra' : `Ver las ${words.length} palabras`}
                    </a>
                </div>
            {/if}
        </section>
    {/if}
</div>

<style>
    section:not(.block) {
        display: grid;
        gap: var(--gap);
    }
    .level {
        display: grid;
        gap: 0.5rem;
    }
    .level + .level {
        margin-top: 0.75rem;
    }
    h3 {
        font-size: 1rem;
    }
    .concept,
    .lesson {
        min-height: 3rem;
    }
    .figure {
        align-self: start;
        padding-top: 0.625rem;
        color: var(--text-soft);
        font-size: var(--size-s);
        font-variant-numeric: tabular-nums;
        line-height: 1.7;
        white-space: nowrap;
    }
    .done {
        color: var(--good);
    }
    /* A flex row with an empty end slot, kept for the editing menu that comes later. */
    .concept-row,
    .lesson-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        min-width: 0;
        padding-block: 0.625rem;
        overflow-wrap: anywhere;
    }
    .lesson-row {
        padding-block: 0.25rem;
    }
    .slot:empty {
        display: none;
    }
    .lesson-title {
        display: grid;
        padding-block: 0.375rem;
    }
    .lesson-row .button {
        flex: none;
        margin-inline: 0 -0.5rem;
    }
    .word {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0 0.75rem;
        padding-block: 0.625rem;
        overflow-wrap: anywhere;
        justify-items: initial;
    }
</style>
