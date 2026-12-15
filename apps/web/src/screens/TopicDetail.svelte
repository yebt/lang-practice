<script lang="ts">
    import { onDestroy } from 'svelte';
    import type { Difficulty, GenerationKind } from '@lp/contracts';
    import { computeCoverage, conceptMastery } from '@lp/engine';
    import AiButton from '../components/AiButton.svelte';
    import CoverageStrip from '../components/CoverageStrip.svelte';
    import FieldError from '../components/FieldError.svelte';
    import Icon from '../components/Icon.svelte';
    import KindChoice from '../components/KindChoice.svelte';
    import { orderConcepts } from '../lib/concepts';
    import { errorMessage } from '../lib/api';
    import { coverageMessage, compactPercent, DIFFICULTY_NAMES, plural } from '../lib/labels';
    import { startLesson } from '../lib/lessons';
    import { lessonResult } from '../lib/practice-session';
    import { href } from '../lib/route';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import { notices } from '../lib/state/notice.svelte';
    import { router } from '../lib/state/router.svelte';
    import { generateContent, resolveTopic } from '../lib/topic-tasks';

    let { topicId, kind }: { topicId: string; kind: GenerationKind } = $props();

    let chosen = $state<Difficulty | null>(null);
    let running = $state.raw<AbortController | null>(null);
    let aiError = $state<string | null>(null);
    let hasNothingToPractise = $state(false);
    let isOpen = true;
    onDestroy(() => (isOpen = false));

    const k = $derived(knowledge.current);
    const topic = $derived(k.topics.find((row) => row.id === topicId));
    const coverage = $derived(computeCoverage(topicId, kind, k));
    const difficulty = $derived(chosen ?? coverage.recommended ?? 'hard');
    const wordCount = $derived(k.senses.filter((row) => row.topicIds.includes(topicId)).length);
    const concepts = $derived.by(() => {
        const mastery = conceptMastery(k);
        return orderConcepts(k.concepts.filter((concept) => concept.topicId === topicId)).map(
            (concept) => ({ concept, mastery: mastery.get(concept.id) ?? 0 }),
        );
    });
    const openLessons = $derived(
        k.lessons
            .filter((lesson) => lesson.topicId === topicId && lesson.completedAt === null)
            .sort((a, b) => b.createdAt - a.createdAt)
            .map((lesson) => ({
                lesson,
                answered: lessonResult(
                    lesson.items,
                    k.reviews.filter((review) => review.lessonId === lesson.id),
                ).answered,
            })),
    );

    function changeKind(next: GenerationKind) {
        chosen = null;
        aiError = null;
        router.go(href.topic(topicId, next), { isReplace: true });
    }

    async function run(task: (signal: AbortSignal) => Promise<void>) {
        const request = new AbortController();
        const here = href.topic(topicId, kind);
        running = request;
        aiError = null;
        try {
            await task(request.signal);
        } catch (error) {
            if (request.signal.aborted) return;
            aiError = errorMessage(error);
            if (isOpen) return;
            // Nobody is left to read it there, and they were told that we would let them know.
            notices.show({
                message: 'La IA no pudo terminar lo que pediste.',
                action: { label: 'Ver el tema', run: () => router.go(here) },
            });
        } finally {
            running = null;
        }
    }

    const preparePlan = () =>
        run(async (signal) => {
            if (!topic) return;
            const resolved = await resolveTopic(topic.name, kind, signal);
            if (isOpen && resolved.topic.id !== topicId) {
                router.go(href.topic(resolved.topic.id, kind), { isReplace: true });
            }
        });

    const generate = () =>
        run(async (signal) => {
            // Read now: the screen may be gone when the answer arrives.
            const words = href.vocabulary(topicId);
            const { changes, lessonId } = await generateContent(topicId, kind, difficulty, signal);
            chosen = null;
            const added = changes.senses.length + changes.exercises.length;
            if (added === 0 && !lessonId) {
                aiError = 'No salió nada que no tuvieras ya. Prueba con otro nivel.';
                return;
            }
            const target = lessonId ? href.practice(lessonId) : words;
            if (isOpen && lessonId) {
                router.go(target);
                return;
            }
            // Someone who went on to do something else is told, not dragged back.
            notices.show({
                message: lessonId
                    ? 'Tu lección está lista.'
                    : `Añadimos ${plural(changes.senses.length, 'significado', 'significados')}.`,
                ...(!isOpen && {
                    action: {
                        label: lessonId ? 'Practicar' : 'Ver',
                        run: () => router.go(target),
                    },
                }),
            });
            if (isOpen) router.go(target);
        });

    async function practise() {
        if (topic) hasNothingToPractise = !(await startLesson('topic', topic.name, topicId));
    }
</script>

<div class="page">
    <div class="title">
        <a class="back" href={href.topics} aria-label="Volver a los temas">
            <Icon name="back" size={22} />
        </a>
        <h1 tabindex="-1">{topic?.name ?? 'Tema no encontrado'}</h1>
    </div>

    {#if !topic}
        <div class="block"><a class="button" href={href.topics}>Ver los temas</a></div>
    {:else}
        <div class="block">
            <div class="actions">
                <button class="button" onclick={practise}>Practicar lo que tengo</button>
                {#if wordCount > 0}
                    <a class="button plain" href={href.vocabulary(topicId)}>
                        Ver {plural(wordCount, 'significado', 'significados')}
                    </a>
                {/if}
            </div>
            {#if hasNothingToPractise}
                <FieldError message="Este tema todavía no tiene palabras ni ejercicios." />
            {/if}
        </div>

        {#if openLessons.length > 0}
            <section>
                <div class="block"><h2>Lecciones sin terminar</h2></div>
                <ul class="rows">
                    {#each openLessons as { lesson, answered } (lesson.id)}
                        <li class="block lesson">
                            <a href={href.practice(lesson.id)}>{lesson.title}</a>
                            <span class="note">{answered} de {lesson.items.length}</span>
                        </li>
                    {/each}
                </ul>
            </section>
        {/if}

        <section class="block">
            <h2>Generar contenido nuevo</h2>
            {#if concepts.length === 0}
                <p>
                    Este tema aún no tiene un plan de contenidos, así que no se puede medir qué
                    niveles cubre.
                </p>
                <AiButton
                    isPrimary
                    label="Preparar el plan"
                    busyLabel="Preparando el plan"
                    isBusy={running !== null}
                    error={aiError}
                    onclick={preparePlan}
                    oncancel={() => running?.abort()}
                />
            {:else}
                <KindChoice legend="¿Qué preparamos?" value={kind} onchange={changeKind} />
                <CoverageStrip {coverage} />
                <p class="message">{coverageMessage(coverage)}</p>
                <fieldset class="choices levels">
                    <legend>Nivel</legend>
                    {#each coverage.levels as level (level.difficulty)}
                        <label class="choice">
                            <input
                                type="radio"
                                name="difficulty"
                                value={level.difficulty}
                                checked={difficulty === level.difficulty}
                                onchange={() => (chosen = level.difficulty)}
                            />
                            <span>{DIFFICULTY_NAMES[level.difficulty]}</span>
                        </label>
                    {/each}
                </fieldset>
                <AiButton
                    isPrimary
                    label={kind === 'words' ? 'Generar palabras' : 'Generar y practicar'}
                    busyLabel="Generando"
                    busyNote="Puede tardar un poco. Puedes seguir usando la app: te avisaremos cuando esté listo."
                    isBusy={running !== null}
                    error={aiError}
                    onclick={generate}
                    oncancel={() => running?.abort()}
                />
            {/if}
        </section>

        {#if concepts.length > 0}
            <section>
                <div class="block">
                    <h2>Qué incluye</h2>
                    <p class="note">El porcentaje indica cuánto dominas cada punto.</p>
                </div>
                <ul class="rows">
                    {#each concepts as { concept, mastery } (concept.id)}
                        <li class="in-margin concept">
                            <span class="note">{compactPercent(mastery)}</span>
                            <span>
                                {concept.label}
                                <span class="note">{DIFFICULTY_NAMES[concept.difficulty]}</span>
                            </span>
                        </li>
                    {/each}
                </ul>
            </section>
        {/if}
    {/if}
</div>

<style>
    section:not(.block) {
        display: grid;
        gap: var(--gap);
    }
    .lesson {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: 3rem;
    }
    .lesson a {
        padding-block: 0.625rem;
    }
    .levels {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .levels legend {
        margin-bottom: 0.5rem;
    }
    .levels .choice {
        gap: 0.5rem;
        padding-inline: 0.625rem;
    }
    .concept {
        padding-block: 0.625rem;
    }
    .concept .note {
        font-variant-numeric: tabular-nums;
        line-height: 1.7;
        white-space: nowrap;
    }
</style>
