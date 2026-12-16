<script lang="ts">
    import { connection } from '../lib/state/connection.svelte';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import Icon from './Icon.svelte';

    const pending = $derived(
        knowledge.pendingCount > 0 ? ` · ${knowledge.pendingCount} por enviar` : '',
    );
    const text = $derived(
        {
            syncing: 'Sincronizando',
            synced: 'Sincronizado',
            offline: `Sin conexión${pending}`,
            failed: `Error al sincronizar${pending}`,
        }[connection.sync],
    );
    const canRetry = $derived(connection.sync === 'offline' || connection.sync === 'failed');
</script>

{#snippet content()}
    <Icon name={canRetry ? 'cloudOff' : 'cloud'} size={18} />
    <span class="text">{text}</span>
{/snippet}

{#if canRetry}
    <button class="status" onclick={connection.retry}>
        {@render content()}
        <span class="visually-hidden">. Reintentar</span>
    </button>
{:else}
    <p class="status">{@render content()}</p>
{/if}

<style>
    .status {
        display: flex;
        align-items: center;
        gap: 0.375rem;
        min-height: var(--target);
        padding: 0;
        border: 0;
        background: none;
        color: var(--text-soft);
        font-size: 0.8125rem;
        line-height: 1.25;
        text-align: left;
    }
    button {
        cursor: pointer;
    }
    /* No room beside the name with large text: the icon stays and the words are still read out. */
    @container header (width < 20em) {
        .text {
            position: absolute;
            width: 1px;
            height: 1px;
            overflow: hidden;
            clip-path: inset(50%);
            white-space: nowrap;
        }
        .status {
            justify-content: center;
            min-width: var(--target);
        }
    }
</style>
