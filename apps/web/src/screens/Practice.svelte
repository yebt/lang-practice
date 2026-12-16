<script lang="ts">
    import { flushSync, onMount } from 'svelte';
    import { newId, type Lesson, type Review } from '@lp/contracts';
    import { buildQuestion, grade, type Knowledge, type Question } from '@lp/engine';
    import AnswerBox from '../components/AnswerBox.svelte';
    import ExpectedAnswers from '../components/ExpectedAnswers.svelte';
    import ExplanationNote from '../components/ExplanationNote.svelte';
    import FieldError from '../components/FieldError.svelte';
    import Icon from '../components/Icon.svelte';
    import LessonSummary from '../components/LessonSummary.svelte';
    import { lessonSource } from '../lib/lessons';
    import { overrideReview } from '../lib/mistakes';
    import { markDifferences } from '../lib/answer-diff';
    import { lessonResult, nextStep, type Step } from '../lib/practice-session';
    import { describeOtherUse } from '../lib/other-use';
    import { questionLanguages } from '../lib/question-language';
    import { href } from '../lib/route';
    import { knowledge } from '../lib/state/knowledge.svelte';

    let { lessonId }: { lessonId: string } = $props();

    type Phase = 'loading' | 'missing' | 'asking' | 'feedback' | 'done';
    let phase = $state<Phase>('loading');
    let lesson = $state.raw<Lesson | null>(null);
    /** Fixed for the whole lesson, so a sync cannot change the question being answered. */
    let snapshot = $state.raw<Knowledge | null>(null);
    let reviews = $state.raw<Review[]>([]);
    let step = $state.raw<Step | null>(null);
    let question = $state.raw<Question | null>(null);
    let review = $state.raw<Review | null>(null);
    let answer = $state('');
    let emptyHint = $state(false);
    /** An object, so that repeating the same text renders, and announces, it again. */
    let otherUse = $state.raw<{ text: string } | null>(null);
    let saveError = $state(false);
    let shownAt = 0;

    let answerInput = $state<HTMLInputElement | HTMLTextAreaElement>();
    let answerStatus = $state<HTMLElement>();
    let continueButton = $state<HTMLButtonElement>();
    let summaryHeading = $state<HTMLElement>();

    const items = $derived.by(() => {
        const k = snapshot;
        return k && lesson ? lesson.items.filter((ref) => buildQuestion(ref, k)) : [];
    });
    const languages = $derived(
        question && snapshot
            ? questionLanguages(question, snapshot)
            : { prompt: null, answer: null },
    );
    const verdict = $derived.by(() => {
        if (!review) return null;
        if (review.isOverridden)
            return { tone: 'good', icon: 'check', text: 'La contamos como correcta' } as const;
        return {
            correct: { tone: 'good', icon: 'check', text: 'Correcto' },
            almost: { tone: 'close', icon: 'almost', text: 'Casi: revisa cómo se escribe' },
            wrong: { tone: 'bad', icon: 'cross', text: 'No es correcto' },
        }[review.verdict] as { tone: string; icon: 'check' | 'almost' | 'cross'; text: string };
    });

    onMount(() => {
        void load();
        window.addEventListener('keydown', onKeydown, { capture: true });
        return () => window.removeEventListener('keydown', onKeydown, { capture: true });
    });

    async function load() {
        const k = await lessonSource.open(lessonId);
        lesson = k.lessons.find((row) => row.id === lessonId) ?? null;
        snapshot = k;
        reviews = k.reviews.filter((row) => row.lessonId === lessonId);
        if (items.length === 0) phase = 'missing';
        else advance();
    }

    /** Runs inside the key or tap event: phones only open the keyboard from there. */
    function advance() {
        step = nextStep(items, reviews);
        question = step && snapshot ? buildQuestion(step.ref, snapshot) : null;
        review = null;
        answer = '';
        emptyHint = false;
        otherUse = null;
        phase = question ? 'asking' : 'done';
        if (phase === 'done') void complete();
        flushSync();
        window.scrollTo(0, 0);
        (question ? answerInput : summaryHeading)?.focus({ preventScroll: true });
        shownAt = performance.now();
    }

    async function complete() {
        if (!lesson || lesson.completedAt !== null) return;
        lesson = { ...lesson, completedAt: Date.now() };
        await persist(() => knowledge.save({ lessons: [lesson!] }));
    }

    function check(event: SubmitEvent) {
        event.preventDefault();
        if (answer.trim()) submit(answer.trim());
        else {
            emptyHint = true;
            otherUse = null;
            answerInput?.focus();
        }
    }

    function submit(text: string) {
        if (phase !== 'asking' || !question || !step) return;
        const { verdict, expected, otherUse: use } = grade(text, question);
        if (use) {
            askAgain(describeOtherUse(question, use));
            return;
        }
        const now = Date.now();
        const given: Review = {
            id: newId(),
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
            ...step.ref,
            lessonId,
            prompt: question.prompt,
            answer: text,
            expected,
            verdict,
            isOverridden: false,
            responseMs: Math.round(performance.now() - shownAt),
            reviewedAt: now,
        };
        review = given;
        reviews = [...reviews, given];
        emptyHint = false;
        phase = 'feedback';
        // Stored before the learner moves on, so closing the tab loses nothing.
        void persist(() => knowledge.save({ reviews: [given] }));
        flushSync();
        continueButton?.focus({ preventScroll: true });
        continueButton?.scrollIntoView({ block: 'nearest' });
    }

    /** The answer is right for another use of the prompt: not a mistake, so nothing is stored. */
    function askAgain(text: string) {
        emptyHint = false;
        otherUse = { text };
        flushSync();
        answerInput?.focus();
        answerInput?.select();
        answerStatus?.scrollIntoView({ block: 'nearest' });
    }

    function accept(target: Review) {
        const accepted = overrideReview(target);
        if (review?.id === target.id) review = accepted;
        reviews = reviews.map((row) => (row.id === target.id ? accepted : row));
        void persist(() => knowledge.save({ reviews: [accepted] }));
        flushSync();
        if (phase === 'feedback') continueButton?.focus();
    }

    async function persist(write: () => Promise<void>) {
        try {
            await write();
            saveError = false;
        } catch (error) {
            console.error(error);
            saveError = true;
        }
    }

    function onKeydown(event: KeyboardEvent) {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === 'Enter') {
            // Holding Enter must not run through check and continue at once.
            if (event.repeat) event.preventDefault();
            else if (phase === 'feedback' && event.target === document.body) advance();
            return;
        }
        const option = question?.options?.[Number(event.key) - 1];
        if (phase === 'asking' && option) {
            answer = option;
            flushSync();
            document.querySelector<HTMLElement>('.option :checked')?.focus();
        }
    }
</script>

<div class={['page', { asking: phase === 'asking' || phase === 'feedback' }]}>
    {#if phase === 'missing'}
        <div class="block">
            <h1 tabindex="-1">Esta lección ya no está disponible</h1>
            <p>Puede que hayas eliminado sus palabras.</p>
            <a class="button primary" href={href.home}>Volver al inicio</a>
        </div>
    {:else if phase === 'done' && lesson}
        <LessonSummary
            {lesson}
            result={lessonResult(items, reviews)}
            onaccept={accept}
            bind:heading={summaryHeading}
        />
        {#if saveError}
            <div class="block">
                <FieldError message="No se pudo guardar en este dispositivo." />
            </div>
        {/if}
    {:else if question && step && lesson}
        <div class="top">
            <a class="leave" href={href.home} aria-label="Salir. La lección queda guardada">
                <Icon name="cross" size={22} />
            </a>
            <div class="where">
                <h1 class="note">{lesson.title}</h1>
                <p class="note count">
                    {step.isRetry ? 'Otra vez: ' : ''}{step.position} de {step.total}
                </p>
                <progress
                    max={step.total}
                    value={step.isRetry
                        ? step.total
                        : step.position - (phase === 'feedback' ? 0 : 1)}
                    aria-label="Avance de la lección"
                ></progress>
            </div>
        </div>

        {#key step}
            <form onsubmit={check} autocomplete="off">
                <div class="block ask">
                    <p class="note" id="instruction">{question.instruction}</p>
                    <p
                        class={['prompt', { long: question.prompt.length > 48 }]}
                        id="prompt"
                        lang={languages.prompt}
                    >
                        {question.prompt}
                    </p>
                    {#if question.label || question.hint}
                        <p id="hint">
                            {#if question.label}<span class="marked">{question.label}</span>{/if}
                            {question.hint ?? ''}
                        </p>
                    {/if}
                </div>

                {#if phase === 'asking'}
                    <div class="block">
                        {#if question.options}
                            <fieldset class="choices" aria-labelledby="instruction prompt">
                                {#each question.options as option, i (option)}
                                    <label class="choice option">
                                        {#if i === 0}
                                            <input
                                                type="radio"
                                                name="answer"
                                                value={option}
                                                bind:group={answer}
                                                bind:this={answerInput}
                                            />
                                        {:else}
                                            <input
                                                type="radio"
                                                name="answer"
                                                value={option}
                                                bind:group={answer}
                                            />
                                        {/if}
                                        <span class="grow" lang={languages.answer}>{option}</span>
                                        <kbd aria-hidden="true">{i + 1}</kbd>
                                    </label>
                                {/each}
                            </fieldset>
                        {:else}
                            <div class="field">
                                <label for="answer">Tu respuesta</label>
                                <AnswerBox
                                    id="answer"
                                    lang={languages.answer}
                                    bind:element={answerInput}
                                    bind:value={answer}
                                    oninput={() => (otherUse = null)}
                                    describedby="instruction prompt hint answer-hint"
                                />
                            </div>
                        {/if}
                        <div id="answer-hint" role="status" bind:this={answerStatus}>
                            {#if emptyHint}
                                <p class="note">
                                    {question.options
                                        ? 'Elige una opción o pulsa «No lo sé».'
                                        : 'Escribe una respuesta o pulsa «No lo sé».'}
                                </p>
                            {:else if otherUse}
                                {#key otherUse}
                                    <p class="other-use">
                                        <Icon name="info" />
                                        <span>{otherUse.text}</span>
                                    </p>
                                {/key}
                            {/if}
                        </div>
                        <div class="actions wide">
                            <button class="button primary large">Comprobar</button>
                            <button class="button large" type="button" onclick={() => submit('')}>
                                No lo sé
                            </button>
                        </div>
                    </div>
                {/if}
            </form>
        {/key}

        <div class="feedback">
            <div role="status">
                {#if review && verdict}
                    <div class={['in-margin verdict', verdict.tone]}>
                        <span class="mark"><Icon name={verdict.icon} size={28} /></span>
                        <div class="lines">
                            <p class="result">{verdict.text}</p>
                            <p>
                                <span class="label">Tu respuesta:</span>
                                {#if review.answer && review.verdict === 'almost'}
                                    <!-- Read once as written, not letter by letter. -->
                                    <span class="said" lang={languages.answer}>
                                        <span class="visually-hidden">{review.answer}</span>
                                        <span aria-hidden="true">
                                            {#each markDifferences(review.answer, review.expected) as part, i (i)}{#if part.isDifferent}<span
                                                        class="marked"
                                                    >
                                                        {part.text}
                                                    </span>{:else}{part.text}{/if}{/each}
                                        </span>
                                    </span>
                                {:else if review.answer}
                                    <span class="said" lang={languages.answer}>
                                        {review.answer}
                                    </span>
                                {:else}
                                    sin responder
                                {/if}
                            </p>
                            <ExpectedAnswers {review} lang={languages.answer} />
                        </div>
                    </div>
                {/if}
            </div>
            {#if review}
                {@const given = review}
                <div class="block">
                    {#if saveError}
                        <FieldError
                            message="No se pudo guardar esta respuesta en el dispositivo."
                        />
                    {/if}
                    <button
                        class="button primary large go"
                        type="button"
                        bind:this={continueButton}
                        onclick={advance}
                    >
                        Continuar
                    </button>
                    {#if given.verdict === 'wrong'}
                        {#if !given.isOverridden && given.answer}
                            <button class="button" type="button" onclick={() => accept(given)}>
                                Mi respuesta era correcta
                            </button>
                        {/if}
                        <!-- The button above already accepts it. -->
                        <ExplanationNote review={given} />
                    {/if}
                </div>
            {/if}
        </div>
    {/if}
</div>

<style>
    .asking {
        gap: 1.5rem;
        padding-top: 0.5rem;
    }
    .top {
        display: grid;
        grid-template-columns: var(--gutter) minmax(0, 1fr);
        align-items: center;
    }
    .leave {
        display: grid;
        place-items: center;
        height: 3rem;
        color: var(--text-soft);
    }
    .where {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 0.25rem 1rem;
        padding-inline: var(--inset) var(--edge);
    }
    h1.note {
        overflow: hidden;
        font-weight: 400;
        letter-spacing: 0;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .count {
        font-variant-numeric: tabular-nums;
    }
    progress {
        grid-column: 1 / -1;
        width: 100%;
        height: 0.375rem;
        border: 0;
        border-radius: 3px;
        appearance: none;
        background: var(--line);
        overflow: hidden;
    }
    progress::-webkit-progress-bar {
        background: var(--line);
    }
    progress::-webkit-progress-value {
        background: var(--ink);
    }
    progress::-moz-progress-bar {
        background: var(--ink);
    }
    form,
    .feedback {
        display: grid;
        gap: 1.25rem;
    }
    .ask {
        gap: 0.5rem;
    }
    .prompt {
        font-size: var(--size-prompt);
        font-weight: 700;
        line-height: 1.2;
        overflow-wrap: anywhere;
    }
    .prompt.long {
        font-size: 1.375rem;
        line-height: 1.35;
    }
    .grow {
        flex: 1;
        overflow-wrap: anywhere;
    }
    kbd {
        color: var(--text-soft);
        font: inherit;
        font-size: var(--size-s);
    }
    /* Takes no room but stays rendered: a live region that was hidden may not be announced. */
    #answer-hint:empty {
        margin-top: calc(-1 * var(--gap));
    }
    .other-use {
        display: flex;
        gap: 0.5rem;
        padding: 0.625rem 0.75rem;
        border: 1px solid var(--ink);
        border-radius: var(--radius);
        background: var(--sheet);
        overflow-wrap: anywhere;
    }
    .other-use :global(.icon) {
        margin-top: 0.125rem;
        color: var(--ink);
    }
    .wide {
        width: 100%;
        max-width: 34rem;
    }
    .wide .button {
        padding-inline: 1.25rem;
    }
    .wide .primary {
        flex: 1;
    }
    .go {
        width: 100%;
        max-width: 20rem;
    }
    .verdict {
        padding-block: 0.875rem;
    }
    .verdict .mark {
        padding-inline: 0.5rem;
    }
    .lines {
        display: grid;
        gap: 0.25rem;
        overflow-wrap: anywhere;
    }
    .lines .label {
        color: var(--text);
        font-weight: 400;
    }
    .result {
        font-size: var(--size-l);
        font-weight: 700;
    }
    .said {
        color: var(--text);
        font-size: var(--size-l);
    }
    .good {
        background: var(--good-bg);
        color: var(--good);
    }
    .close {
        background: var(--close-bg);
        color: var(--close);
    }
    .bad {
        background: var(--bad-bg);
        color: var(--bad);
    }
    /* Single letters: the highlighter must not push them apart. */
    .said .marked {
        padding-inline: 0.04em;
        margin-inline: 0;
        border-radius: 2px;
        box-shadow: inset 0 -2px var(--close);
    }
    .bad .said {
        text-decoration: line-through;
        text-decoration-color: var(--bad);
        text-decoration-thickness: 2px;
    }
    @media (pointer: coarse) {
        kbd {
            display: none;
        }
    }
</style>
