<script lang="ts">
    import { onMount, untrack } from 'svelte';
    import { clock } from '../lib/labels';

    /** Most answers arrive before this, and a clock would only make them feel slow. */
    const VISIBLE_AFTER_MS = 5_000;

    /** When the wait began; by default, when this appeared. */
    let { since }: { since?: number } = $props();
    // Read from the clock each time: timers stop while a phone has the page in the background.
    const startedAt = untrack(() => since) ?? Date.now();
    let elapsed = $state(Date.now() - startedAt);
    onMount(() => {
        const timer = window.setInterval(() => (elapsed = Date.now() - startedAt), 1000);
        return () => window.clearInterval(timer);
    });
</script>

{#if elapsed >= VISIBLE_AFTER_MS}
    <span class="note">
        <span class="visually-hidden">Tiempo transcurrido:</span>
        {clock(elapsed)}
    </span>
{/if}

<style>
    .note {
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }
</style>
