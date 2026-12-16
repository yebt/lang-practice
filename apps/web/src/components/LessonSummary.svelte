<script lang="ts">
    import type { Lesson, Review } from '@lp/contracts';
    import { percent, plural } from '../lib/labels';
    import { startLesson } from '../lib/lessons';
    import type { LessonResult } from '../lib/practice-session';
    import { href } from '../lib/route';
    import ExplanationNote from './ExplanationNote.svelte';
    import FieldError from './FieldError.svelte';
    import Icon from './Icon.svelte';
    import ReviewAnswer from './ReviewAnswer.svelte';

    interface Props {
        lesson: Lesson;
        result: LessonResult;
        onaccept: (review: Review) => void;
        heading?: HTMLElement | undefined;
    }
    let { lesson, result, onaccept, heading = $bindable() }: Props = $props();

    let hasNothingLeft = $state(false);

    async function again() {
        hasNothingLeft = !(await startLesson(lesson.mode, lesson.title, lesson.topicId));
    }
</script>

<div class="block">
    <h1 tabindex="-1" bind:this={heading}>Lección terminada</h1>
    <p class="score">
        <span class="marked">{result.correct} de {result.answered}</span>
        a la primera, {percent(result.answered ? result.correct / result.answered : 0)}
    </p>
    <div class="actions">
        <button class="button primary large" onclick={again}>Otra lección</button>
        <a class="button large" href={href.home}>Volver al inicio</a>
    </div>
    {#if hasNothingLeft}
        <FieldError message="No queda nada más que practicar de este tipo." />
    {/if}
</div>

{#if result.mistakes.length > 0}
    <section>
        <div class="block">
            <h2>{plural(result.mistakes.length, 'error', 'errores')} para repasar</h2>
        </div>
        <ul class="rows">
            {#each result.mistakes as review (review.id)}
                <li class="in-margin">
                    <span class="mark"><Icon name="cross" /></span>
                    <div class="item">
                        <ReviewAnswer {review} />
                        <ExplanationNote {review} onaccept={() => onaccept(review)} />
                    </div>
                </li>
            {/each}
        </ul>
    </section>
{:else}
    <div class="block">
        <p>
            {result.correct === result.answered
                ? 'Sin errores en esta lección.'
                : 'No te queda ningún error por repasar.'}
        </p>
    </div>
{/if}

<style>
    .score {
        font-size: var(--size-xl);
        line-height: 1.35;
    }
    section {
        display: grid;
        gap: var(--gap);
    }
    li {
        padding-block: 0.875rem;
    }
    .item {
        display: grid;
        gap: 0.375rem;
    }
    .mark {
        padding-top: 0.25rem;
        color: var(--bad);
    }
</style>
