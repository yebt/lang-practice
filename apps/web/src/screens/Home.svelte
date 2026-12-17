<script lang="ts">
    import type { Lesson, LessonMode } from '@lp/contracts';
    import { summarize } from '@lp/engine';
    import FieldError from '../components/FieldError.svelte';
    import { compactPercent, plural } from '../lib/labels';
    import { startLesson } from '../lib/lessons';
    import { groupMistakes } from '../lib/mistakes';
    import { lessonResult } from '../lib/practice-session';
    import { href } from '../lib/route';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import { notices } from '../lib/state/notice.svelte';
    import { orders } from '../lib/state/orders.svelte';

    const k = $derived(knowledge.current);
    const summary = $derived(summarize(k, Date.now()));
    const isEmpty = $derived(k.senses.length === 0 && k.exercises.length === 0);
    const toCorrect = $derived(groupMistakes(k.reviews).filter((group) => !group.isRecovered));
    const topics = $derived(k.topics.toSorted((a, b) => a.name.localeCompare(b.name, 'es')));

    const UNFINISHED_SHOWN = 3;
    /** Started and left, newest first. */
    const unfinished = $derived(
        k.lessons
            .filter((row) => row.completedAt === null)
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .flatMap((lesson) => {
                const reviews = k.reviews.filter((review) => review.lessonId === lesson.id);
                if (reviews.length === 0) return [];
                return [{ lesson, answered: lessonResult(lesson.items, reviews).answered }];
            })
            .slice(0, UNFINISHED_SHOWN),
    );

    /** The latest order that ended with content and was not seen yet. */
    const ready = $derived(
        orders.server.find((order) => order.state === 'done' && !orders.seen.has(order.id)),
    );

    let topicId = $state('');
    let problem = $state<{ mode: LessonMode; message: string } | null>(null);

    const EMPTY_MESSAGES: Record<LessonMode, string> = {
        smart: 'Ahora mismo no hay nada que practicar. Añade palabras nuevas.',
        topic: 'Este tema todavía no tiene palabras ni ejercicios.',
        random: 'Todavía no hay nada que practicar.',
        mistakes: 'No tienes errores pendientes.',
    };

    async function start(mode: LessonMode, title: string, topic: string | null = null) {
        problem = null;
        if (!(await startLesson(mode, title, topic))) {
            problem = { mode, message: EMPTY_MESSAGES[mode] };
        }
    }

    function startTopic(event: SubmitEvent) {
        event.preventDefault();
        const topic = topics.find((row) => row.id === topicId);
        if (topic) void start('topic', topic.name, topic.id);
        else problem = { mode: 'topic', message: 'Elige un tema.' };
    }

    async function discard(lesson: Lesson) {
        await knowledge.save({ lessons: [{ ...lesson, deletedAt: Date.now() }] });
        notices.show({
            message: 'Lección descartada. Tus respuestas se conservan.',
            action: { label: 'Deshacer', run: () => void knowledge.save({ lessons: [lesson] }) },
        });
    }
</script>

<div class="page">
    <div class="title"><h1 tabindex="-1">Hoy</h1></div>

    {#if isEmpty}
        <div class="block">
            <p class="lead">Tu cuaderno está vacío.</p>
            <p>
                Añade una palabra o frase en inglés con su traducción y podrás practicarla
                enseguida, también sin conexión.
            </p>
            <a class="button primary large" href={href.newEntry}>Añadir la primera palabra</a>
        </div>
    {:else}
        <section class="block">
            <p class="lead">
                {#if summary.due > 0}
                    <span class="marked">{plural(summary.due, 'repaso', 'repasos')}</span> para hoy{summary.fresh >
                    0
                        ? ` y ${plural(summary.fresh, 'pregunta nueva', 'preguntas nuevas')}`
                        : ''}
                {:else if summary.fresh > 0}
                    <span class="marked">
                        {plural(summary.fresh, 'pregunta nueva', 'preguntas nuevas')}
                    </span>
                    te {summary.fresh === 1 ? 'espera' : 'esperan'}
                {:else}
                    Estás al día. Puedes adelantar los próximos repasos.
                {/if}
            </p>
            <button
                class="button primary large go"
                onclick={() => start('smart', 'Lección de hoy')}
            >
                Practicar
            </button>
            {#if problem?.mode === 'smart'}<FieldError message={problem.message} />{/if}
            {#if ready}
                <p class="ready">
                    Tu contenido de <em>{ready.topic.name}</em> está listo ·
                    <button class="button plain" onclick={() => orders.open(ready)}>Ver</button>
                </p>
            {/if}
            {#if unfinished.length > 0}
                <div class="resume">
                    <h2 class="note">Dejaste a medias</h2>
                    <ul>
                        {#each unfinished as { lesson, answered } (lesson.id)}
                            <li>
                                <p id="resume-{lesson.id}">
                                    «{lesson.title}»: {answered} de {lesson.items.length}.
                                </p>
                                <div class="actions">
                                    <a
                                        class="button"
                                        href={href.practice(lesson.id)}
                                        aria-describedby="resume-{lesson.id}"
                                    >
                                        Continuarla
                                    </a>
                                    <button
                                        class="button plain"
                                        aria-describedby="resume-{lesson.id}"
                                        onclick={() => discard(lesson)}
                                    >
                                        Descartar
                                    </button>
                                </div>
                            </li>
                        {/each}
                    </ul>
                </div>
            {/if}
        </section>

        <section class="block">
            <h2>Elige qué practicar</h2>
            <form class="field" onsubmit={startTopic}>
                <label for="home-topic">Por tema</label>
                {#if topics.length > 0}
                    <div class="inline">
                        <select id="home-topic" bind:value={topicId}>
                            <option value="">Elige un tema</option>
                            {#each topics as topic (topic.id)}
                                <option value={topic.id}>{topic.name}</option>
                            {/each}
                        </select>
                        <button class="button">Empezar</button>
                    </div>
                {:else}
                    <p class="note">
                        Aún no tienes temas. <a href={href.topics}>Crear un tema</a>
                    </p>
                {/if}
                {#if problem?.mode === 'topic'}<FieldError message={problem.message} />{/if}
            </form>
            <div class="actions">
                <button class="button" onclick={() => start('random', 'Al azar')}>Al azar</button>
                <button
                    class="button"
                    disabled={toCorrect.length === 0}
                    onclick={() => start('mistakes', 'Errores')}
                >
                    {toCorrect.length === 0 ? 'Errores: ninguno' : `Errores (${toCorrect.length})`}
                </button>
            </div>
            {#if problem?.mode === 'random' || problem?.mode === 'mistakes'}
                <FieldError message={problem.message} />
            {/if}
        </section>

        <section class="progress">
            <div class="block"><h2>Tu progreso</h2></div>
            <ul class="rows">
                <li class="in-margin">
                    <span class="figure">{summary.learned}</span>
                    <span>Aprendidas: las recordarás al menos una semana</span>
                </li>
                <li class="in-margin">
                    <span class="figure">{k.entries.length}</span>
                    <span>{k.entries.length === 1 ? 'Palabra o frase' : 'Palabras y frases'}</span>
                </li>
                {#if summary.accuracy !== null}
                    <li class="in-margin">
                        <span class="figure">{compactPercent(summary.accuracy)}</span>
                        <span>Respuestas acertadas</span>
                    </li>
                {/if}
            </ul>
        </section>
    {/if}
</div>

<style>
    .lead {
        font-size: var(--size-xl);
        line-height: 1.35;
        max-width: 26ch;
    }
    .go {
        width: 100%;
        max-width: 20rem;
    }
    .resume {
        display: grid;
        gap: 0.625rem;
        margin-top: 0.75rem;
    }
    .resume h2 {
        font-weight: 600;
    }
    .resume ul {
        display: grid;
        gap: var(--gap);
    }
    .resume li {
        display: grid;
        gap: 0.375rem;
    }
    .ready .button {
        min-height: 2.5rem;
        margin-inline: -0.25rem 0;
    }
    .inline {
        display: flex;
        gap: 0.5rem;
    }
    .inline select {
        flex: 1;
        min-width: 0;
    }
    .progress {
        display: grid;
        gap: var(--gap);
    }
    .rows > li {
        padding-block: 0.625rem;
    }
    .figure {
        font-weight: 700;
        font-variant-numeric: tabular-nums;
    }
</style>
