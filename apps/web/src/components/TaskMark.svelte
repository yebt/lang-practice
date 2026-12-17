<script lang="ts">
    import type { TaskMark } from '../lib/queue/view';
    import Icon, { type IconName } from './Icon.svelte';
    import Spinner from './Spinner.svelte';

    let { mark }: { mark: TaskMark } = $props();

    /** The word is read aloud; the mark only repeats it, so colour is never the only signal. */
    const MARKS: Record<TaskMark, { icon: IconName | null; word: string }> = {
        device: { icon: 'upload', word: 'En el dispositivo' },
        queued: { icon: 'clock', word: 'Esperando' },
        running: { icon: null, word: 'Preparando' },
        done: { icon: 'check', word: 'Listo' },
        failed: { icon: 'cross', word: 'Falló' },
        skipped: { icon: 'dash', word: 'Omitido' },
        cancelled: { icon: 'dash', word: 'Cancelado' },
    };
    const shown = $derived(MARKS[mark]);
</script>

<span class={['mark', mark]}>
    {#if shown.icon}<Icon name={shown.icon} size={18} />{:else}<Spinner />{/if}
    <span class="visually-hidden">{shown.word}:</span>
</span>

<style>
    .mark {
        display: flex;
        justify-content: end;
        padding-top: 0.15rem;
        color: var(--text-soft);
    }
    .done {
        color: var(--good);
    }
    .failed {
        color: var(--bad);
    }
    .running,
    .device {
        color: var(--ink);
    }
</style>
