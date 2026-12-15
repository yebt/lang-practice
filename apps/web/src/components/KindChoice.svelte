<script lang="ts">
    import type { GenerationKind } from '@lp/contracts';
    import { KIND_OPTIONS } from '../lib/labels';

    interface Props {
        value: GenerationKind;
        legend: string;
        onchange?: (kind: GenerationKind) => void;
    }
    let { value = $bindable(), legend, onchange }: Props = $props();
    const uid = $props.id();
</script>

<fieldset class="choices">
    <legend>{legend}</legend>
    {#each KIND_OPTIONS as [kind, { name, detail }] (kind)}
        <label class="choice">
            <input
                type="radio"
                name={uid}
                value={kind}
                bind:group={value}
                onchange={() => onchange?.(kind)}
            />
            <span>
                <strong>{name}</strong>
                <span class="note">{detail}</span>
            </span>
        </label>
    {/each}
</fieldset>

<style>
    legend {
        margin-bottom: 0.5rem;
    }
    strong {
        font-weight: 600;
    }
    .note {
        display: block;
        line-height: 1.35;
    }
</style>
