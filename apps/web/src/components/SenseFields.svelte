<script lang="ts">
    import { DIFFICULTIES } from '@lp/contracts';
    import { DIFFICULTY_NAMES, PART_OF_SPEECH_OPTIONS } from '../lib/labels';
    import type { SenseForm } from '../lib/vocabulary';
    import FieldError from './FieldError.svelte';

    interface Props {
        sense: SenseForm;
        index: number;
        errors: Record<string, string>;
        onremove?: (() => void) | undefined;
    }
    let { sense = $bindable(), index, errors, onremove }: Props = $props();

    const uid = $props.id();
    const translationsError = $derived(errors[`${sense.key}.translations`]);
    const partOfSpeechError = $derived(errors[`${sense.key}.partOfSpeech`]);
    const isDraft = $derived(sense.source === 'ai' && sense.id === null);

    let isExpanded = $state(false);
    const hasUnsavedDetails = $derived(
        sense.id === null && Boolean(sense.definition || sense.exampleEn || sense.exampleEs),
    );
    // What the AI filled in must be seen before it is saved.
    $effect(() => {
        if (hasUnsavedDetails) isExpanded = true;
    });
</script>

<fieldset>
    <legend>{index === 0 ? 'Significado' : `Significado ${index + 1}`}</legend>
    {#if isDraft}
        <label class="pick">
            <input type="checkbox" bind:checked={sense.isIncluded} />
            Guardar esta propuesta de la IA
        </label>
    {/if}
    <div class="field">
        <label for="{uid}-translations">Traducción al español</label>
        <input
            id="{uid}-translations"
            type="text"
            maxlength="2000"
            autocomplete="off"
            enterkeyhint="done"
            bind:value={sense.translations}
            aria-invalid={Boolean(translationsError)}
            aria-describedby="{uid}-help {uid}-translations-error"
        />
        <p class="note" id="{uid}-help">Separa con comas si vale más de una.</p>
        <FieldError id="{uid}-translations-error" message={translationsError} />
    </div>
    <div class="field short">
        <label for="{uid}-pos">Tipo de palabra</label>
        <select
            id="{uid}-pos"
            bind:value={sense.partOfSpeech}
            aria-invalid={Boolean(partOfSpeechError)}
            aria-describedby="{uid}-pos-error"
        >
            <option value="" disabled>Elige uno</option>
            {#each PART_OF_SPEECH_OPTIONS as [value, { name }] (value)}
                <option {value}>{name}</option>
            {/each}
        </select>
        <FieldError id="{uid}-pos-error" message={partOfSpeechError} />
    </div>
    <details bind:open={isExpanded}>
        <summary>Definición, ejemplo y nivel</summary>
        <div class="more">
            <div class="field">
                <label for="{uid}-definition">
                    Definición breve <span class="optional">(opcional)</span>
                </label>
                <textarea
                    id="{uid}-definition"
                    rows="2"
                    maxlength="4000"
                    bind:value={sense.definition}></textarea>
            </div>
            <div class="field">
                <label for="{uid}-example-en">
                    Ejemplo en inglés <span class="optional">(opcional)</span>
                </label>
                <textarea
                    id="{uid}-example-en"
                    lang="en"
                    rows="2"
                    maxlength="4000"
                    bind:value={sense.exampleEn}></textarea>
            </div>
            <div class="field">
                <label for="{uid}-example-es">
                    Traducción del ejemplo <span class="optional">(opcional)</span>
                </label>
                <textarea
                    id="{uid}-example-es"
                    rows="2"
                    maxlength="4000"
                    bind:value={sense.exampleEs}></textarea>
            </div>
            <div class="field short">
                <label for="{uid}-difficulty">Nivel</label>
                <select id="{uid}-difficulty" bind:value={sense.difficulty}>
                    {#each DIFFICULTIES as value (value)}
                        <option {value}>{DIFFICULTY_NAMES[value]}</option>
                    {/each}
                </select>
            </div>
        </div>
    </details>
    {#if onremove}
        <button class="button plain danger" type="button" onclick={onremove}>
            Quitar este significado
        </button>
    {/if}
</fieldset>

<style>
    fieldset {
        display: grid;
        gap: var(--gap);
        justify-items: start;
        width: 100%;
        min-width: 0;
        padding-top: var(--gap);
        border-top: 1px solid var(--line);
    }
    legend {
        float: left;
        font-size: 1.0625rem;
    }
    .short {
        max-width: 16rem;
    }
    .pick {
        display: flex;
        align-items: center;
        gap: 0.625rem;
        min-height: var(--target);
    }
    details {
        width: 100%;
    }
    summary {
        width: fit-content;
        padding-block: 0.625rem;
        color: var(--ink);
        cursor: pointer;
    }
    .more {
        display: grid;
        gap: var(--gap);
        padding-top: 0.5rem;
    }
</style>
