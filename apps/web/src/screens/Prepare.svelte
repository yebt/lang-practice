<script lang="ts">
    import { onMount, untrack } from 'svelte';
    import {
        DIFFICULTIES,
        newId,
        type ContentAmount,
        type ContentOrderRequest,
        type Difficulty,
        type GenerationKind,
    } from '@lp/contracts';
    import { computeCoverage } from '@lp/engine';
    import FieldError from '../components/FieldError.svelte';
    import Icon from '../components/Icon.svelte';
    import MultiChoice from '../components/MultiChoice.svelte';
    import { DIFFICULTY_NAMES, KIND_CHOICES } from '../lib/labels';
    import { findSimilarTopic, orderSummary, prepareLevelNote } from '../lib/queue/view';
    import { estimateOrder, plannedKinds, waitMessage } from '../lib/queue/waits';
    import { href } from '../lib/route';
    import { connection } from '../lib/state/connection.svelte';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import { notices } from '../lib/state/notice.svelte';
    import { orders } from '../lib/state/orders.svelte';
    import { router } from '../lib/state/router.svelte';

    let { topicId }: { topicId: string | null } = $props();

    const AMOUNTS: { value: ContentAmount; label: string; detail: string }[] = [
        { value: 'batch', label: 'Una tanda', detail: 'Unas 10 por nivel' },
        { value: 'cover', label: 'Hasta cubrir el nivel', detail: 'Varias tandas, como mucho 4' },
    ];

    const k = $derived(knowledge.current);
    /** The topic chosen from a link or from a suggestion; null while a name is typed. */
    let chosenId = $state(untrack(() => topicId));
    let name = $state('');
    let kinds = $state<GenerationKind[]>(['lesson']);
    let levels = $state<Difficulty[]>([]);
    let amount = $state<ContentAmount>('batch');
    let instructions = $state('');
    let errors = $state<{ topic?: string | undefined; kinds?: string; levels?: string }>({});
    let isSending = $state(false);
    let nameInput = $state<HTMLInputElement>();

    const chosen = $derived(k.topics.find((row) => row.id === chosenId) ?? null);
    const match = $derived(chosen ? null : findSimilarTopic(name, k.topics));
    /** The existing topic the order goes to, if any. */
    const target = $derived(chosen ?? (match?.isExact ? match.topic : null));
    const needsSyllabus = $derived(
        !target || !k.concepts.some((concept) => concept.topicId === target.id),
    );
    const hasLessons = $derived(
        target !== null && k.exercises.some((row) => row.topicIds.includes(target.id)),
    );
    const kindOptions = $derived(
        KIND_CHOICES.map((option) =>
            option.value === 'variations' && !hasLessons
                ? { ...option, detail: 'Necesita lecciones primero', isDisabled: true }
                : option,
        ),
    );
    const usable = $derived(kinds.filter((kind) => kind !== 'variations' || hasLessons));
    const chosenLevels = $derived(DIFFICULTIES.filter((level) => levels.includes(level)));
    const levelOptions = $derived(
        DIFFICULTIES.map((difficulty) => ({
            value: difficulty,
            label: DIFFICULTY_NAMES[difficulty],
            detail: prepareLevelNote(
                needsSyllabus || !target
                    ? []
                    : (usable.length > 0 ? usable : (['lesson'] as const)).map((kind) =>
                          computeCoverage(target.id, kind, k).levels.find(
                              (level) => level.difficulty === difficulty,
                          )!,
                      ),
                needsSyllabus,
            ),
        })),
    );

    const isOffline = $derived(connection.sync === 'offline');
    const summary = $derived(
        usable.length > 0 && chosenLevels.length > 0
            ? orderSummary({ kinds: usable, difficulties: chosenLevels, needsSyllabus })
            : null,
    );
    const wait = $derived(
        summary && orders.timings
            ? waitMessage(
                  estimateOrder(
                      plannedKinds({ kinds: usable, difficulties: chosenLevels, needsSyllabus }),
                      amount,
                      orders.timings,
                  ),
              )
            : null,
    );

    // The level the topic needs next; a new topic starts easy.
    let hasDefaultLevel = false;
    $effect(() => {
        if (hasDefaultLevel || !knowledge.isReady) return;
        hasDefaultLevel = true;
        const recommended = target ? computeCoverage(target.id, 'lesson', k).recommended : null;
        levels = [recommended ?? 'easy'];
    });

    onMount(() => {
        if (!isOffline) void orders.loadTimings();
    });

    function change() {
        chosenId = null;
        name = '';
        errors = {};
        void Promise.resolve().then(() => nameInput?.focus());
    }

    async function send(event: SubmitEvent) {
        event.preventDefault();
        const topicName = target?.name ?? name.trim();
        errors = {
            ...(!topicName && { topic: 'Escribe el tema o elige uno tuyo.' }),
            ...(usable.length === 0 && { kinds: 'Elige al menos qué preparar.' }),
            ...(chosenLevels.length === 0 && { levels: 'Elige al menos un nivel.' }),
        };
        if (Object.keys(errors).length > 0) {
            document.querySelector<HTMLElement>('input[aria-invalid="true"]')?.focus();
            return;
        }
        isSending = true;
        const request: ContentOrderRequest = {
            id: newId(),
            topic: target ? { id: target.id } : { name: topicName },
            kinds: usable,
            difficulties: chosenLevels,
            amount,
            instructions: instructions.trim() || null,
        };
        const wasOffline = isOffline;
        try {
            await orders.create(request, topicName);
        } finally {
            isSending = false;
        }
        notices.show({
            message: wasOffline ? 'Pedido guardado en el dispositivo.' : 'Pedido enviado.',
        });
        router.go(href.orders(request.id));
    }
</script>

<div class="page">
    <div class="title">
        <a
            class="back"
            href={chosen ? href.topic(chosen.id) : href.topics}
            aria-label={chosen ? 'Volver al tema' : 'Volver a los temas'}
        >
            <Icon name="back" size={22} />
        </a>
        <h1 tabindex="-1">Preparar contenido</h1>
    </div>

    <form class="block" novalidate onsubmit={send}>
        <div class="field">
            {#if chosen}
                <span class="label" id="topic-label">Tema</span>
                <div class="chosen" aria-labelledby="topic-label">
                    <span class="topic-name">{chosen.name}</span>
                    <button type="button" class="button plain" onclick={change}>Cambiar</button>
                </div>
            {:else}
                <label for="prepare-topic">Tema</label>
                <input
                    id="prepare-topic"
                    type="text"
                    maxlength="200"
                    autocomplete="off"
                    list="prepare-topics"
                    bind:this={nameInput}
                    bind:value={name}
                    oninput={() => (errors.topic = undefined)}
                    aria-invalid={Boolean(errors.topic)}
                    aria-describedby="prepare-topic-help prepare-topic-error"
                />
                <datalist id="prepare-topics">
                    {#each k.topics as topic (topic.id)}<option value={topic.name}></option>{/each}
                </datalist>
                <p class="note" id="prepare-topic-help">
                    Elige uno tuyo o escribe uno nuevo, por ejemplo: comida, hablar del pasado.
                </p>
                {#if match && !match.isExact}
                    <p class="suggestion">
                        Ya tienes «{match.topic.name}».
                        <button
                            type="button"
                            class="button plain"
                            onclick={() => (chosenId = match.topic.id)}
                        >
                            Usarlo
                        </button>
                    </p>
                {/if}
                <FieldError id="prepare-topic-error" message={errors.topic} />
            {/if}
        </div>

        <div class="group">
            <MultiChoice
                legend="Qué preparar"
                options={kindOptions}
                bind:value={kinds}
                invalid={Boolean(errors.kinds)}
                describedBy="prepare-kinds-error"
            />
            <FieldError id="prepare-kinds-error" message={errors.kinds} />
        </div>

        <div class="group">
            <MultiChoice
                legend="Niveles"
                options={levelOptions}
                bind:value={levels}
                isRow
                invalid={Boolean(errors.levels)}
                describedBy="prepare-levels-error"
            />
            <FieldError id="prepare-levels-error" message={errors.levels} />
        </div>

        <fieldset class="choices">
            <legend>Cantidad por nivel</legend>
            {#each AMOUNTS as option (option.value)}
                <label class="choice">
                    <input type="radio" name="amount" value={option.value} bind:group={amount} />
                    <span>
                        {option.label}
                        <span class="note detail">{option.detail}</span>
                    </span>
                </label>
            {/each}
        </fieldset>

        <div class="field">
            <label for="prepare-instructions">
                Instrucciones <span class="optional">(opcional)</span>
            </label>
            <textarea
                id="prepare-instructions"
                rows="3"
                maxlength="500"
                bind:value={instructions}
                aria-describedby="prepare-instructions-help"></textarea>
            <p class="note" id="prepare-instructions-help">
                Por ejemplo: vocabulario de restaurante, frases cortas.
            </p>
        </div>

        <div class="send">
            {#if connection.isKeyMissing}
                <p class="note">
                    Falta la clave de OpenRouter: el pedido esperará hasta que la añadas.
                    <a href={href.settings}>Añadir la clave en Ajustes</a>
                </p>
            {/if}
            <div class="recap" aria-live="polite">
                {#if summary}<p>{summary}</p>{/if}
                {#if wait}<p class="note">{wait}</p>{/if}
                <p class="note">
                    {isOffline
                        ? 'Sin conexión: se enviará solo cuando vuelva.'
                        : 'Puedes cerrar la app; seguirá preparándose.'}
                </p>
            </div>
            <button class="button primary large" disabled={isSending}>
                {isOffline ? 'Guardar pedido' : 'Enviar pedido'}
            </button>
        </div>
    </form>
</div>

<style>
    form {
        gap: 1.5rem;
    }
    .chosen {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.25rem 1rem;
    }
    .topic-name {
        font-size: var(--size-l);
        font-weight: 600;
        overflow-wrap: anywhere;
    }
    .chosen .button {
        margin-inline: 0;
    }
    .suggestion {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0 0.75rem;
    }
    .suggestion .button {
        margin-inline: 0;
    }
    .group {
        display: grid;
        gap: 0.5rem;
        width: 100%;
    }
    legend {
        margin-bottom: 0.5rem;
    }
    .detail {
        display: block;
    }
    .send,
    .recap {
        display: grid;
        gap: 0.5rem;
        max-width: 34rem;
    }
    .send {
        gap: 1rem;
    }
</style>
