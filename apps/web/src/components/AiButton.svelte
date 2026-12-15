<script lang="ts">
    import { connection } from '../lib/state/connection.svelte';
    import FieldError from './FieldError.svelte';

    interface Props {
        label: string;
        busyLabel: string;
        isBusy: boolean;
        error?: string | null;
        isPrimary?: boolean;
        type?: 'button' | 'submit';
        onclick?: () => void;
        oncancel?: () => void;
    }
    let {
        label,
        busyLabel,
        isBusy,
        error = null,
        isPrimary = false,
        type = 'button',
        onclick,
        oncancel,
    }: Props = $props();

    const uid = $props.id();
    const blocked = $derived(isBusy ? null : connection.aiBlockedReason);
</script>

<div class="ai">
    <div class="actions">
        <button
            class={['button', { primary: isPrimary }]}
            {type}
            disabled={blocked !== null}
            aria-disabled={isBusy}
            aria-describedby={blocked ? uid : undefined}
            onclick={(event) => {
                if (isBusy) event.preventDefault();
                else onclick?.();
            }}
        >
            {#if isBusy}<span class="spinner" aria-hidden="true"></span>{/if}
            {isBusy ? busyLabel : label}
        </button>
        {#if isBusy && oncancel}
            <button class="button plain" type="button" onclick={oncancel}>Cancelar</button>
        {/if}
    </div>
    {#if blocked}<p class="note" id={uid}>{blocked}</p>{/if}
    <div role="status">
        {#if isBusy}<span class="visually-hidden">{busyLabel}</span>{/if}
        <FieldError message={isBusy ? null : error} />
    </div>
</div>

<style>
    .ai {
        display: grid;
        gap: 0.375rem;
    }
    .spinner {
        width: 1rem;
        height: 1rem;
        border: 2px solid currentColor;
        border-right-color: transparent;
        border-radius: 50%;
        animation: turn 0.9s linear infinite;
    }
    @keyframes turn {
        to {
            transform: rotate(1turn);
        }
    }
    @media (prefers-reduced-motion: reduce) {
        .spinner {
            animation-duration: 4s;
        }
    }
</style>
