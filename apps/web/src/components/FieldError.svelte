<script lang="ts">
    import Icon from './Icon.svelte';

    let { id, message }: { id?: string; message: string | null | undefined } = $props();
</script>

{#if message}
    <p class="error" {id}><Icon name="alert" size={18} /> {message}</p>
{/if}
