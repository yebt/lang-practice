<script lang="ts">
    import { notices } from '../lib/state/notice.svelte';
    import { appUpdate } from '../lib/state/update.svelte';

    const shown = $derived(
        notices.current ??
            (appUpdate.apply
                ? {
                      message: 'Hay una versión nueva.',
                      action: { label: 'Actualizar', run: appUpdate.apply },
                  }
                : null),
    );
    const dismiss = () => (notices.current ? notices.dismiss() : appUpdate.dismiss());

    function act() {
        const run = shown?.action?.run;
        dismiss();
        run?.();
    }
</script>

<!-- The live region exists before its content, otherwise it would not be announced. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
    class="place"
    role="status"
    onpointerenter={notices.pause}
    onpointerleave={notices.resume}
    onfocusin={notices.pause}
    onfocusout={notices.resume}
>
    {#if shown}
        <div class={['notice', { plain: !shown.action }]}>
            <p>{shown.message}</p>
            {#if shown.action}
                <button onclick={act}>{shown.action.label}</button>
            {/if}
            <button onclick={dismiss}>Cerrar</button>
        </div>
    {/if}
</div>

<style>
    .place {
        position: fixed;
        z-index: 2;
        inset: auto 0 calc(var(--nav-height) + env(safe-area-inset-bottom, 0px) + 0.75rem);
        display: grid;
        justify-items: center;
        padding-inline: 0.75rem;
        pointer-events: none;
    }
    .notice {
        display: flex;
        align-items: center;
        gap: 0.25rem;
        width: 100%;
        max-width: 30rem;
        padding: 0.25rem 0.5rem 0.25rem 1rem;
        border-radius: var(--radius);
        background: var(--text);
        color: var(--paper);
        pointer-events: auto;
    }
    /* It may appear right over the button just pressed, which must stay usable. */
    .plain {
        pointer-events: none;
    }
    .plain button {
        pointer-events: auto;
    }
    p {
        flex: 1;
        padding-block: 0.5rem;
        font-size: 0.9375rem;
        line-height: 1.35;
    }
    button {
        min-height: var(--target);
        padding-inline: 0.625rem;
        border: 0;
        background: none;
        color: inherit;
        font-weight: 600;
        text-decoration: underline;
        text-underline-offset: 0.2em;
        cursor: pointer;
    }
    button:focus-visible {
        outline-color: currentColor;
        outline-offset: -4px;
    }
    @media (min-width: 60rem) {
        .place {
            bottom: 1.25rem;
        }
    }
</style>
