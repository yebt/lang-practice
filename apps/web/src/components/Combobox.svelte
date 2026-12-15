<script lang="ts" generics="Option extends { id: string }">
    import { tick, type Snippet } from 'svelte';
    import type { HTMLInputAttributes } from 'svelte/elements';
    import { moveActive, placePanel, type Placement } from '../lib/combobox';
    import Icon from './Icon.svelte';

    interface Props {
        /** For the label and the help text, which belong to whoever uses this. */
        id: string;
        describedBy?: string;
        enterkeyhint?: HTMLInputAttributes['enterkeyhint'];
        listLabel: string;
        options: Option[];
        /**
         * Name of the current choice, shown while closed: choosing closes the panel and leaving
         * restores it. Without it the box only searches: the panel stays open to choose several
         * and the text is kept.
         */
        chosenText?: string;
        query: string;
        isSelected: (id: string) => boolean;
        isDisabled?: (id: string) => boolean;
        /** For screen readers; the panel shows the same in `header`. */
        announcement: string;
        header: Snippet;
        option: Snippet<[Option, boolean]>;
        onchoose: (option: Option) => void;
        onopen?: () => void;
        ontype?: () => void;
        /** Enter without an active option. */
        onenter?: () => void;
    }
    let {
        id,
        describedBy,
        enterkeyhint,
        listLabel,
        options,
        chosenText,
        query = $bindable(),
        isSelected,
        isDisabled = () => false,
        announcement,
        header,
        option: optionContent,
        onchoose,
        onopen,
        ontype,
        onenter,
    }: Props = $props();

    let root = $state<HTMLElement>();
    let input = $state<HTMLInputElement>();
    let isOpen = $state(false);
    let activeId = $state<string | null>(null);
    let placement = $state.raw<Placement>({ side: 'below', maxHeight: 0 });

    const isSelect = $derived(chosenText !== undefined);
    // By id, so new results never move the mark to another option.
    const activeIndex = $derived(options.findIndex((option) => option.id === activeId));
    const optionId = (index: number) => `${id}-option-${index}`;

    $effect(() => {
        if (!isOpen) return;
        // Appearing keyboards only resize the visual viewport on some phones.
        const viewport = window.visualViewport;
        viewport?.addEventListener('resize', place);
        return () => viewport?.removeEventListener('resize', place);
    });
    $effect(() => {
        if (isOpen && activeIndex >= 0) {
            document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
        }
    });

    function place() {
        if (!input) return;
        const top = window.visualViewport?.offsetTop ?? 0;
        const height = window.visualViewport?.height ?? window.innerHeight;
        placement = placePanel(input.getBoundingClientRect(), { top, bottom: top + height });
    }

    function show() {
        place();
        isOpen = true;
    }

    function open() {
        if (isOpen) return;
        show();
        activeId = isSelect ? (options.find((option) => isSelected(option.id))?.id ?? null) : null;
        onopen?.();
    }

    function close() {
        if (!isOpen) return;
        isOpen = false;
        activeId = null;
        if (isSelect) query = '';
    }

    /** Closes with the focus still in the box, ready to type over the name. */
    async function closeHere() {
        close();
        input?.focus();
        await tick();
        if (isSelect) input?.select();
    }

    function type(text: string) {
        query = text;
        if (!isOpen) show();
        // Remote results may still be the old ones, so Enter must not take the first of them.
        activeId = isSelect && text.trim() ? (options[0]?.id ?? null) : null;
        ontype?.();
    }

    function choose(option: Option) {
        activeId = option.id;
        if (isDisabled(option.id)) return;
        if (isSelect) void closeHere();
        onchoose(option);
    }

    function onkeydown(event: KeyboardEvent) {
        // While composing, these keys belong to the input method. Safari only says so with 229.
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape' && isOpen) {
            event.preventDefault();
            void closeHere();
            return;
        }
        if (event.target !== input) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!isOpen) return open();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            activeId = options[moveActive(activeIndex, options.length, step)]?.id ?? null;
        } else if (event.key === 'Enter') {
            event.preventDefault();
            const active = options[activeIndex];
            if (isOpen && active) choose(active);
            else if (isOpen) onenter?.();
            // The phone keyboard stays after choosing, and its Enter means that it is done.
            else if (!isSelect) open();
        }
    }
</script>

<svelte:window onscroll={() => isOpen && place()} />
<!-- Tapping empty space does not take the focus away on every phone. -->
<svelte:document
    onpointerdown={(event) => {
        if (isOpen && !root?.contains(event.target as Node)) close();
    }}
/>

<!-- svelte-ignore a11y_no_static_element_interactions: it listens for what is inside -->
<div
    class="combobox"
    bind:this={root}
    {onkeydown}
    onfocusout={(event) => {
        if (!root?.contains(event.relatedTarget as Node | null)) close();
    }}
>
    <input
        {id}
        bind:this={input}
        type="text"
        role="combobox"
        maxlength="100"
        autocomplete="off"
        autocapitalize="off"
        autocorrect="off"
        spellcheck="false"
        {enterkeyhint}
        aria-autocomplete="list"
        aria-expanded={isOpen && options.length > 0}
        aria-controls={isOpen && options.length > 0 ? `${id}-list` : undefined}
        aria-activedescendant={isOpen && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        aria-describedby={describedBy}
        placeholder={isOpen ? chosenText : undefined}
        value={isOpen ? query : (chosenText ?? query)}
        oninput={(event) => type(event.currentTarget.value)}
        onclick={open}
        onfocus={() => isSelect && input?.select()}
    />
    {#if isOpen && query}
        <!-- Out of the tab order: the keyboard already has ways to delete the text. -->
        <button
            class="end"
            type="button"
            tabindex="-1"
            aria-label="Borrar el texto"
            onmousedown={(event) => event.preventDefault()}
            onclick={() => type('')}
        >
            <Icon name="cross" size={18} />
        </button>
    {:else}
        <span class="end chevron"><Icon name="chevron" size={18} /></span>
    {/if}
    <p class="visually-hidden" role="status">{isOpen ? announcement : ''}</p>

    {#if isOpen}
        <!-- Pressing here must not take the focus from the box. Scrolling by touch still works. -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
            class={['panel', placement.side]}
            style:max-height="{placement.maxHeight}px"
            onmousedown={(event) => event.preventDefault()}
        >
            <div class="header">{@render header()}</div>
            {#if options.length > 0}
                <!-- Browsers make scrollable boxes focusable unless told otherwise. -->
                <ul
                    id="{id}-list"
                    role="listbox"
                    tabindex="-1"
                    aria-label={listLabel}
                    aria-multiselectable={!isSelect}
                >
                    {#each options as option, index (option.id)}
                        {@const selected = isSelected(option.id)}
                        <!-- svelte-ignore a11y_click_events_have_key_events: the box handles the keys -->
                        <li
                            id={optionId(index)}
                            role="option"
                            tabindex="-1"
                            class={{ active: index === activeIndex }}
                            aria-selected={selected}
                            aria-disabled={isDisabled(option.id)}
                            onclick={() => choose(option)}
                        >
                            {@render optionContent(option, selected)}
                        </li>
                    {/each}
                </ul>
            {/if}
        </div>
    {/if}
</div>

<style>
    .combobox {
        position: relative;
        width: 100%;
        min-width: 0;
    }
    input {
        padding-right: 2.75rem;
        text-overflow: ellipsis;
    }
    input::placeholder {
        color: var(--text-soft);
        opacity: 1;
    }
    .end {
        position: absolute;
        inset: 0 0 auto auto;
        display: grid;
        place-items: center;
        width: 2.75rem;
        height: 3rem;
        padding: 0;
        border: 0;
        background: none;
        color: var(--text-soft);
    }
    button.end {
        cursor: pointer;
    }
    .chevron {
        pointer-events: none;
    }
    .panel {
        position: absolute;
        /* Over the title bar and the bottom navigation. */
        z-index: 2;
        inset-inline: 0;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        border: 1px solid var(--control);
        border-radius: var(--radius);
        background: var(--sheet);
        box-shadow: 0 6px 20px rgb(0 0 0 / 0.18);
    }
    /* The gap that `placePanel` counts on. */
    .below {
        top: calc(100% + 8px);
    }
    .above {
        bottom: calc(100% + 8px);
    }
    .header {
        flex: none;
        padding: 0.5rem 0.75rem;
    }
    ul {
        min-height: 0;
        overflow-y: auto;
        overscroll-behavior: contain;
        border-top: 1px solid var(--line);
        outline: none;
    }
    li {
        min-height: var(--target);
        padding: 0.625rem 0.75rem;
        cursor: pointer;
        touch-action: manipulation;
    }
    li + li {
        border-top: 1px solid var(--line);
    }
    li[aria-disabled='true'] {
        cursor: default;
    }
    li.active {
        background: color-mix(in srgb, var(--ink) 13%, var(--sheet));
        box-shadow: inset 3px 0 var(--ink);
    }
    li:active:not([aria-disabled='true']) {
        background: var(--line);
    }
    @media (hover: hover) and (pointer: fine) {
        li:hover:not(.active, [aria-disabled='true']) {
            background: var(--paper);
        }
    }
</style>
