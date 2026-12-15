<script lang="ts">
    import { href } from '../lib/route';
    import { connection } from '../lib/state/connection.svelte';
    import FieldError from './FieldError.svelte';
    import Spinner from './Spinner.svelte';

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
            {#if isBusy}<Spinner />{/if}
            {isBusy ? busyLabel : label}
        </button>
        {#if isBusy && oncancel}
            <button class="button plain" type="button" onclick={oncancel}>Cancelar</button>
        {/if}
    </div>
    {#if blocked}
        <p class="note blocked">
            <span id={uid}>{blocked}</span>
            {#if connection.isKeyMissing}<a href={href.settings}>Añadir la clave en Ajustes</a>{/if}
        </p>
    {/if}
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
    .blocked {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        column-gap: 0.5rem;
    }
    .blocked a {
        display: inline-flex;
        align-items: center;
        min-height: var(--target);
    }
</style>
