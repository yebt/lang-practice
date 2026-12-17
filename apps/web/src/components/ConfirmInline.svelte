<script lang="ts">
    import type { Snippet } from 'svelte';

    interface Props {
        confirmLabel: string;
        /** The choice that changes nothing. */
        keepLabel?: string;
        onconfirm: () => void;
        oncancel: () => void;
        /** What will happen. */
        children: Snippet;
    }
    let { confirmLabel, keepLabel = 'Cancelar', onconfirm, oncancel, children }: Props = $props();
    const uid = $props.id();

    function closeOnEscape(event: KeyboardEvent) {
        if (event.key === 'Escape') oncancel();
    }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="confirm" role="group" aria-labelledby={uid} onkeydown={closeOnEscape}>
    <p id={uid}>{@render children()}</p>
    <div class="actions">
        <button class="button danger" type="button" onclick={onconfirm}>{confirmLabel}</button>
        <!-- Focus starts on the choice that changes nothing. -->
        <button class="button" type="button" onclick={oncancel} {@attach (node) => node.focus()}>
            {keepLabel}
        </button>
    </div>
</div>

<style>
    .confirm {
        display: grid;
        gap: 0.75rem;
        width: 100%;
        max-width: 34rem;
        padding: 0.875rem;
        border: 1px solid var(--bad);
        border-radius: var(--radius);
        overflow-wrap: anywhere;
    }
</style>
