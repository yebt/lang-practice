<script lang="ts">
    import { errorMessage } from '../lib/api';
    import { settings } from '../lib/state/settings.svelte';
    import FieldError from './FieldError.svelte';

    const view = $derived(settings.modelSave);
    let status = $state<HTMLElement>();

    function retry() {
        // The button is about to disappear, and the focus with it.
        status?.focus();
        settings.retryModels();
    }
</script>

<!-- The live region exists before its content, otherwise it would not be announced. -->
<div class={['save', { 'has-failed': view?.status === 'failed' }]}>
    <div class="status" role="status" tabindex="-1" bind:this={status}>
        {#if view?.status === 'saving'}
            <p class="note">Guardando</p>
        {:else if view?.status === 'saved'}
            <p class="note">Cambios guardados</p>
        {:else if view?.status === 'failed'}
            <FieldError message="No se guardó el último cambio. {errorMessage(view.error)}" />
        {/if}
    </div>
    {#if view?.status === 'failed'}
        <button class="button" type="button" onclick={retry}>Reintentar</button>
    {/if}
</div>

<style>
    .status:focus {
        outline: none;
    }
    .has-failed {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        width: 100%;
    }
</style>
