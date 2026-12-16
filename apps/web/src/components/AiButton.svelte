<script lang="ts">
    import { href } from '../lib/route';
    import { connection } from '../lib/state/connection.svelte';
    import Elapsed from './Elapsed.svelte';
    import FieldError from './FieldError.svelte';
    import Spinner from './Spinner.svelte';

    interface Props {
        label: string;
        busyLabel: string;
        /** What the learner can do meanwhile. */
        busyNote?: string;
        isBusy: boolean;
        error?: string | null;
        isPrimary?: boolean;
        /** For lists, where a bordered button on every row would be too loud. */
        isPlain?: boolean;
        type?: 'button' | 'submit';
        onclick?: () => void;
        oncancel?: () => void;
    }
    let {
        label,
        busyLabel,
        busyNote,
        isBusy,
        error = null,
        isPrimary = false,
        isPlain = false,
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
            class={['button', { primary: isPrimary, plain: isPlain }]}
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
        <!-- Outside the status below, or it would be announced every second. -->
        {#if isBusy}<Elapsed />{/if}
    </div>
    {#if blocked}
        <p class="note blocked">
            <span id={uid}>{blocked}</span>
            {#if connection.isKeyMissing}<a href={href.settings}>Añadir la clave en Ajustes</a>{/if}
        </p>
    {/if}
    <div role="status">
        {#if isBusy}
            <span class="visually-hidden">{busyLabel}</span>
            {#if busyNote}<p class="note">{busyNote}</p>{/if}
        {/if}
        <!-- While blocked, the reason above already says it: a failure from before would repeat it. -->
        <FieldError message={isBusy || blocked ? null : error} />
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
