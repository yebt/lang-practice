<script lang="ts">
    import { tick } from 'svelte';
    import AiButton from '../components/AiButton.svelte';
    import FieldError from '../components/FieldError.svelte';
    import Icon from '../components/Icon.svelte';
    import SenseFields from '../components/SenseFields.svelte';
    import { api, errorMessage } from '../lib/api';
    import { href } from '../lib/route';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import { notices } from '../lib/state/notice.svelte';
    import { router } from '../lib/state/router.svelte';
    import {
        blankForm,
        blankSense,
        entryToForm,
        findEntry,
        mergeDrafts,
        planDelete,
        planSave,
        sensesOf,
        splitList,
        validateForm,
    } from '../lib/vocabulary';

    /** Null adds a new entry. The parent recreates this screen when it changes. */
    let { entryId }: { entryId: string | null } = $props();

    // The form starts from what is stored and then belongs to the learner until it is saved.
    const initialForm = () =>
        entryId === null ? blankForm() : entryToForm(entryId, knowledge.current);
    let form = $state(initialForm());

    let errors = $state<Record<string, string>>({});
    let hasTriedToSave = $state(false);
    let saveError = $state<string | null>(null);
    let enriching = $state.raw<AbortController | null>(null);
    let enrichError = $state<string | null>(null);
    let englishInput = $state<HTMLInputElement>();
    let formElement = $state<HTMLFormElement>();

    const k = $derived(knowledge.current);
    const existing = $derived(form && entryId === null ? findEntry(form.english, k) : undefined);
    const includedCount = $derived(form?.senses.filter((sense) => sense.isIncluded).length ?? 0);

    // After a failed attempt, each message disappears as soon as its field is right.
    $effect(() => {
        if (form && hasTriedToSave) errors = validateForm(form, k);
    });

    async function save(event: SubmitEvent) {
        event.preventDefault();
        if (!form) return;
        saveError = null;
        hasTriedToSave = true;
        errors = validateForm(form, k);
        if (Object.keys(errors).length > 0) {
            await tick();
            formElement?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
            return;
        }
        const plan = planSave($state.snapshot(form), k, Date.now());
        try {
            await knowledge.save(plan.changes);
        } catch {
            saveError = 'No se pudo guardar en este dispositivo. Inténtalo de nuevo.';
            return;
        }
        const english = form.english.trim();
        notices.show({
            message: {
                created: `«${english}» guardada.`,
                extended: `«${english}» ya estaba: le añadimos lo nuevo.`,
                updated: 'Cambios guardados.',
                unchanged: entryId
                    ? 'No había cambios.'
                    : `Ya tenías «${english}» con ese significado.`,
            }[plan.outcome],
        });
        if (entryId !== null) {
            router.go(href.vocabulary());
            return;
        }
        // Ready for the next word; the topic stays because words are usually added in groups.
        enriching?.abort();
        hasTriedToSave = false;
        errors = {};
        enrichError = null;
        form = blankForm(form.topics);
        englishInput?.focus();
    }

    async function enrich() {
        if (!form) return;
        enrichError = null;
        if (!form.english.trim()) {
            enrichError = 'Escribe primero la palabra en inglés.';
            englishInput?.focus();
            return;
        }
        const request = new AbortController();
        enriching = request;
        const target = form;
        try {
            const { senses } = await api.enrich(
                {
                    english: target.english.trim(),
                    spanish: splitList(target.senses[0]?.translations ?? '')[0] ?? null,
                },
                request.signal,
            );
            // The form may have been saved and emptied while the answer was on its way.
            if (form === target)
                target.senses = mergeDrafts($state.snapshot(target.senses), senses);
        } catch (error) {
            if (!request.signal.aborted) enrichError = errorMessage(error);
        } finally {
            enriching = null;
        }
    }

    function addSense() {
        form?.senses.push(blankSense());
        void tick().then(() => {
            const inputs = formElement?.querySelectorAll<HTMLElement>('fieldset .field input');
            inputs?.[inputs.length - 1]?.focus();
        });
    }

    async function remove() {
        if (entryId === null || !form) return;
        const { changes, undo } = planDelete(entryId, k, Date.now());
        const english = form.english;
        await knowledge.save(changes);
        router.go(href.vocabulary());
        notices.show({
            message: `«${english}» eliminada.`,
            action: { label: 'Deshacer', run: () => void knowledge.save(undo) },
        });
    }
</script>

<div class="page">
    <div class="title">
        <a class="back" href={href.vocabulary()} aria-label="Volver al vocabulario">
            <Icon name="back" size={22} />
        </a>
        <h1 tabindex="-1">{entryId === null ? 'Añadir palabra' : 'Editar palabra'}</h1>
    </div>

    {#if !form}
        <div class="block">
            <p>Esta palabra ya no está en tu vocabulario.</p>
            <a class="button" href={href.vocabulary()}>Ver el vocabulario</a>
        </div>
    {:else}
        <form class="block" novalidate onsubmit={save} bind:this={formElement}>
            <div class="field">
                <label for="english">Palabra o frase en inglés</label>
                <input
                    id="english"
                    class="english"
                    type="text"
                    lang="en"
                    maxlength="500"
                    autocomplete="off"
                    autocapitalize="off"
                    autocorrect="off"
                    spellcheck="false"
                    data-route-focus={entryId === null ? '' : undefined}
                    bind:this={englishInput}
                    bind:value={form.english}
                    aria-invalid={Boolean(errors['english'])}
                    aria-describedby="english-error english-existing"
                />
                <FieldError id="english-error" message={errors['english']} />
                {#if existing}
                    <p class="note" id="english-existing">
                        Ya la tienes como {sensesOf(existing.id, k)
                            .map((sense) => `«${sense.translations[0]}»`)
                            .join(', ')}. Lo que guardes se añadirá a esa entrada.
                    </p>
                {/if}
            </div>

            <AiButton
                label="Completar con IA"
                busyLabel="Buscando significados"
                isBusy={enriching !== null}
                error={enrichError}
                onclick={enrich}
                oncancel={() => enriching?.abort()}
            />

            {#each form.senses as sense, index (sense.key)}
                <SenseFields
                    bind:sense={form.senses[index]!}
                    {index}
                    {errors}
                    onremove={form.senses.length > 1
                        ? () => form?.senses.splice(form.senses.indexOf(sense), 1)
                        : undefined}
                />
            {/each}
            <button class="button" type="button" onclick={addSense}>
                <Icon name="plus" /> Otro significado
            </button>

            <div class="field topics">
                <label for="topics">Tema <span class="optional">(opcional)</span></label>
                <input
                    id="topics"
                    type="text"
                    maxlength="500"
                    list="topic-names"
                    autocomplete="off"
                    bind:value={form.topics}
                    aria-describedby="topics-help"
                />
                <datalist id="topic-names">
                    {#each k.topics as topic (topic.id)}<option value={topic.name}></option>{/each}
                </datalist>
                <p class="note" id="topics-help">Separa con comas si pertenece a varios.</p>
            </div>

            <div class="save">
                <button class="button primary large">
                    {includedCount > 1 ? `Guardar ${includedCount} significados` : 'Guardar'}
                </button>
                <FieldError message={errors['senses'] ?? saveError} />
            </div>
        </form>

        {#if entryId !== null}
            <div class="block">
                <button class="button danger" onclick={remove}> Eliminar palabra </button>
            </div>
        {/if}
    {/if}
</div>

<style>
    form {
        gap: 1.25rem;
    }
    .english {
        font-size: 1.25rem;
    }
    .topics {
        padding-top: var(--gap);
        border-top: 1px solid var(--line);
    }
    .save {
        display: grid;
        gap: 0.5rem;
        justify-items: start;
    }
</style>
