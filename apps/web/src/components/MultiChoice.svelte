<script lang="ts" generics="Value extends string">
    import type { Snippet } from 'svelte';

    interface Option {
        value: Value;
        label: string;
        /** Under the label, as in KINDS. */
        detail?: string | undefined;
        isDisabled?: boolean;
    }
    interface Props {
        legend: string;
        options: Option[];
        value: Value[];
        /** Three short options side by side once there is room for them. */
        isRow?: boolean;
        invalid?: boolean;
        describedBy?: string | undefined;
        /** After the legend text, such as «(opcional)». */
        legendNote?: Snippet;
    }
    let {
        legend,
        options,
        value = $bindable(),
        isRow = false,
        invalid = false,
        describedBy,
        legendNote,
    }: Props = $props();
</script>

<fieldset class={['choices', { row: isRow }]} aria-describedby={describedBy}>
    <legend>
        {legend}{#if legendNote}{' '}{@render legendNote()}{/if}
    </legend>
    {#each options as option (option.value)}
        <label class="choice">
            <input
                type="checkbox"
                value={option.value}
                disabled={option.isDisabled}
                aria-invalid={invalid || undefined}
                bind:group={value}
            />
            <span>
                {option.label}
                {#if option.detail}<span class="note detail">{option.detail}</span>{/if}
            </span>
        </label>
    {/each}
</fieldset>

<style>
    legend {
        margin-bottom: 0.5rem;
    }
    .detail {
        display: block;
    }
    .choice:has(:disabled) {
        border-style: dashed;
        border-color: var(--line);
        color: var(--text-soft);
        cursor: not-allowed;
    }
    /* On a 360 px phone three side by side leave too little room for the words. */
    @media (min-width: 30rem) {
        .row {
            grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .row .choice {
            gap: 0.5rem;
            padding-inline: 0.625rem;
        }
    }
</style>
