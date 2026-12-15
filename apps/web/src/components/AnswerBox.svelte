<script lang="ts">
    /** A single-line answer that shows all of itself: it grows with the text and Enter sends it. */
    interface Props {
        value: string;
        element: HTMLInputElement | HTMLTextAreaElement | undefined;
        id: string;
        lang: string | null;
        describedby: string;
        oninput: () => void;
    }
    let {
        value = $bindable(),
        element = $bindable(),
        id,
        lang,
        describedby,
        oninput,
    }: Props = $props();

    const sizesItself = CSS.supports('field-sizing', 'content');

    $effect(() => {
        void value;
        fit();
    });

    function fit() {
        if (sizesItself || !element) return;
        element.style.height = 'auto';
        element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
    }

    /**
     * Any Enter ends up here, also from phones that report no key. One that only confirms the text
     * of an input method does not, because it inserts no line break.
     */
    function sendOnEnter(event: InputEvent) {
        if (event.inputType !== 'insertLineBreak' && event.inputType !== 'insertParagraph') return;
        event.preventDefault();
        element?.form?.requestSubmit();
    }

    /** Line breaks can still be pasted, dropped or dictated. */
    function clean() {
        oninput();
        if (!element?.value.includes('\n')) return;
        const caret = element.selectionStart;
        value = element.value = element.value.replaceAll('\n', ' ');
        element.setSelectionRange(caret, caret);
    }
</script>

<svelte:window onresize={fit} />

<textarea
    {id}
    rows="1"
    maxlength="500"
    {lang}
    autocomplete="off"
    autocapitalize="off"
    autocorrect="off"
    spellcheck="false"
    enterkeyhint="go"
    bind:this={element}
    bind:value
    onbeforeinput={sendOnEnter}
    oninput={clean}
    aria-describedby={describedby}></textarea>

<style>
    textarea {
        --lines: 6;
        display: block;
        min-height: 3rem;
        /* In em, like the line height: the lines, the padding and the border. */
        max-height: calc(var(--lines) * 1.5em + 1.25rem + 2px);
        overflow-y: auto;
        resize: none;
        field-sizing: content;
        font-size: 1.25rem;
        line-height: 1.5;
    }
</style>
