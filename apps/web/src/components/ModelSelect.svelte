<script lang="ts">
    import type { ModelOption } from '@lp/contracts';

    interface Props {
        label: string;
        options: ModelOption[];
        /** Null follows the general model, only where `followLabel` offers it. */
        value: string | null;
        followLabel?: string;
        onchange: (id: string | null) => void;
    }
    let { label, options, value, followLabel, onchange }: Props = $props();
    const uid = $props.id();
</script>

<div class="field">
    <label for={uid}>{label}</label>
    <select
        id={uid}
        value={value ?? ''}
        onchange={(event) => onchange(event.currentTarget.value || null)}
    >
        {#if followLabel}<option value="">{followLabel}</option>{/if}
        {#each options as option (option.id)}
            <option value={option.id}>{option.name}</option>
        {/each}
    </select>
</div>

<style>
    select {
        min-width: 0;
        text-overflow: ellipsis;
    }
    @media (min-width: 48rem) {
        .field {
            grid-template-columns: 12rem minmax(0, 1fr);
            align-items: center;
            gap: 1rem;
            max-width: 100%;
        }
    }
</style>
