<script lang="ts">
    import { tick } from 'svelte';
    import { saveApiKeyRequestSchema } from '@lp/contracts';
    import { errorMessage } from '../lib/api';
    import { settings } from '../lib/state/settings.svelte';
    import ConfirmInline from './ConfirmInline.svelte';
    import FieldError from './FieldError.svelte';
    import Spinner from './Spinner.svelte';

    let typedKey = $state('');
    let isVisible = $state(false);
    let isReplacing = $state(false);
    let isConfirming = $state(false);
    let busy = $state<'saving' | 'removing' | null>(null);
    let keyError = $state<string | null>(null);
    let removeError = $state<string | null>(null);
    let done = $state('');
    let input = $state<HTMLInputElement>();
    let current = $state<HTMLElement>();
    let removeButton = $state<HTMLButtonElement>();

    const source = $derived(settings.apiKey.source);
    const ending = $derived(
        settings.apiKey.lastFour ? `, termina en ${settings.apiKey.lastFour}` : '',
    );
    const isFormOpen = $derived(source === null || isReplacing);

    async function openForm() {
        isReplacing = true;
        isConfirming = false;
        done = '';
        await tick();
        input?.focus();
    }

    async function closeForm() {
        typedKey = '';
        isVisible = false;
        isReplacing = false;
        keyError = null;
        await tick();
        current?.focus();
    }

    async function save(event: SubmitEvent) {
        event.preventDefault();
        if (busy) return;
        done = '';
        const parsed = saveApiKeyRequestSchema.safeParse({ apiKey: typedKey });
        if (!parsed.success) {
            keyError = typedKey.trim()
                ? 'Esa clave no está completa o tiene espacios. Cópiala entera desde OpenRouter.'
                : 'Pega tu clave de OpenRouter.';
            input?.focus();
            return;
        }
        keyError = null;
        busy = 'saving';
        try {
            await settings.saveApiKey(parsed.data.apiKey);
            await closeForm();
            done = 'Clave comprobada y guardada.';
        } catch (error) {
            keyError = errorMessage(error);
            input?.focus();
        } finally {
            busy = null;
        }
    }

    async function cancelRemoval() {
        isConfirming = false;
        await tick();
        removeButton?.focus();
    }

    async function remove() {
        isConfirming = false;
        removeError = null;
        done = '';
        busy = 'removing';
        try {
            await settings.removeApiKey();
            done = 'Clave quitada.';
        } catch (error) {
            removeError = errorMessage(error);
        } finally {
            busy = null;
        }
        await tick();
        current?.focus();
    }
</script>

<section class="block">
    <h2>Clave de OpenRouter</h2>
    <p class="current" tabindex="-1" bind:this={current}>
        {#if source === 'app'}
            <strong>Guardada en la app</strong>{ending}.
        {:else if source === 'environment'}
            <strong>Tomada del entorno del servidor</strong>{ending}. Si guardas otra aquí, se usará
            la tuya.
        {:else}
            <strong>Sin clave.</strong> Las acciones con IA necesitan una; practicar funciona sin ella.
        {/if}
    </p>

    {#if isFormOpen}
        <form novalidate onsubmit={save}>
            <div class="field">
                <label for="api-key">{source === null ? 'Tu clave' : 'Clave nueva'}</label>
                <div class="with-button">
                    <!-- No name attribute: the key must never end up in an address. -->
                    <input
                        id="api-key"
                        type={isVisible ? 'text' : 'password'}
                        maxlength="500"
                        autocomplete="off"
                        autocapitalize="off"
                        autocorrect="off"
                        spellcheck="false"
                        enterkeyhint="done"
                        readonly={busy === 'saving'}
                        bind:this={input}
                        bind:value={typedKey}
                        oninput={() => (keyError = null)}
                        aria-invalid={Boolean(keyError)}
                        aria-describedby="api-key-error api-key-help"
                    />
                    <button
                        class="button"
                        type="button"
                        aria-label={isVisible ? 'Ocultar la clave' : 'Mostrar la clave'}
                        onclick={() => (isVisible = !isVisible)}
                    >
                        {isVisible ? 'Ocultar' : 'Mostrar'}
                    </button>
                </div>
                <div role="alert"><FieldError id="api-key-error" message={keyError} /></div>
                <p class="note" id="api-key-help">
                    Se guarda en tu servidor y no se vuelve a mostrar.
                </p>
                <a
                    class="external"
                    href="https://openrouter.ai/keys"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    Conseguir una clave en OpenRouter
                    <span class="visually-hidden">(se abre en otra pestaña)</span>
                </a>
            </div>
            <div class="actions">
                <button class="button primary" aria-disabled={busy === 'saving'}>
                    {#if busy === 'saving'}<Spinner /> Comprobando la clave{:else}Guardar clave{/if}
                </button>
                {#if source !== null && busy === null}
                    <button class="button plain" type="button" onclick={closeForm}>Cancelar</button>
                {/if}
            </div>
        </form>
    {:else if isConfirming}
        <ConfirmInline confirmLabel="Quitar clave" onconfirm={remove} oncancel={cancelRemoval}>
            ¿Quitar la clave guardada? Si el servidor tiene una clave en su entorno, se usará esa.
            Si no, las acciones con IA se desactivarán hasta que guardes otra.
        </ConfirmInline>
    {:else}
        <div class="actions">
            <button class="button" type="button" disabled={busy !== null} onclick={openForm}>
                {source === 'app' ? 'Cambiar clave' : 'Usar otra clave'}
            </button>
            {#if source === 'app'}
                <button
                    class="button danger"
                    type="button"
                    disabled={busy !== null}
                    bind:this={removeButton}
                    onclick={() => {
                        isConfirming = true;
                        done = '';
                    }}
                >
                    {#if busy === 'removing'}<Spinner /> Quitando la clave{:else}Quitar clave{/if}
                </button>
            {/if}
        </div>
    {/if}
    <div class="outcome" role="status">
        {#if busy === 'saving'}<span class="visually-hidden">Comprobando la clave</span>{/if}
        {#if done}<p class="note">{done}</p>{/if}
        <FieldError message={removeError} />
    </div>
</section>

<style>
    .current {
        overflow-wrap: anywhere;
    }
    .current:focus {
        outline: none;
    }
    form {
        display: grid;
        gap: var(--gap);
        width: 100%;
    }
    .with-button {
        display: flex;
        gap: 0.5rem;
    }
    .with-button input {
        flex: 1;
        min-width: 0;
    }
    .with-button .button {
        flex: none;
        min-width: 5.75rem;
    }
    .external {
        display: inline-flex;
        align-items: center;
        justify-self: start;
        min-height: var(--target);
    }
    .outcome:empty {
        display: none;
    }
</style>
