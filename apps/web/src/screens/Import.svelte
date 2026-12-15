<script lang="ts">
    import { tick } from 'svelte';
    import { DIFFICULTIES, type Difficulty, type GenerationKind } from '@lp/contracts';
    import FieldError from '../components/FieldError.svelte';
    import Icon from '../components/Icon.svelte';
    import { checkImport, type CheckedImport } from '../lib/import/check';
    import { describeCounts, READ_PROBLEMS } from '../lib/import/messages';
    import { planImport, undoImport, type ImportPlan } from '../lib/import/plan';
    import { MAX_IMPORT_CHARS, readImport } from '../lib/import/read';
    import { buildPrompt, emptyTemplate } from '../lib/import/template';
    import { DIFFICULTY_NAMES, KIND_OPTIONS, plural } from '../lib/labels';
    import { href } from '../lib/route';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import { notices } from '../lib/state/notice.svelte';

    const AMOUNTS = [5, 10, 20];
    /** Long lists stay readable and fast on a phone; the rest is counted. */
    const MAX_LISTED = 60;
    /** Bytes; the text itself is measured again once read. */
    const MAX_FILE_BYTES = 2 * MAX_IMPORT_CHARS;

    let topic = $state('');
    let levels = $state<Difficulty[]>([]);
    let kinds = $state<GenerationKind[]>([]);
    let amount = $state(10);
    let copied = $state<'done' | 'manual' | null>(null);
    let pasted = $state('');
    let fileName = $state<string | null>(null);
    let problem = $state<string | null>(null);

    let checked = $state.raw<CheckedImport | null>(null);
    let skipped = $state.raw<ReadonlySet<string>>(new Set());
    let isSaving = $state(false);
    let done = $state.raw<ImportPlan | null>(null);

    let promptArea = $state<HTMLTextAreaElement>();
    let pasteArea = $state<HTMLTextAreaElement>();
    let heading = $state<HTMLElement>();

    const prompt = $derived(buildPrompt({ topic, levels, kinds, amount }));
    const k = $derived(knowledge.current);
    /** What the text holds, whatever is left out: the list on screen must not jump around. */
    const preview = $derived(checked && !done ? planImport(checked, k, new Set(), 0) : null);
    const chosen = $derived(checked && !done ? planImport(checked, k, skipped, 0) : null);
    const summary = $derived(chosen && describeCounts(chosen.counts));
    const hasChanges = $derived(chosen !== null && Object.keys(chosen.changes).length > 0);
    const hasAnythingNew = $derived(preview !== null && Object.keys(preview.changes).length > 0);
    const stage = $derived(done ? 'done' : checked ? 'preview' : 'compose');
    const title = $derived(
        { compose: 'Importar', preview: 'Revisa antes de importar', done: 'Contenido importado' }[
            stage
        ],
    );

    /** A new step replaces the page, so the focus goes to its heading like on a new screen. */
    async function show(change: () => void) {
        change();
        await tick();
        window.scrollTo(0, 0);
        heading?.focus({ preventScroll: true });
    }

    async function copyPrompt() {
        try {
            await navigator.clipboard.writeText(prompt);
            copied = 'done';
        } catch {
            // Without a secure context there is no clipboard API: the old command may still work.
            promptArea?.focus();
            promptArea?.select();
            copied = document.execCommand('copy') ? 'done' : 'manual';
        }
    }

    function downloadTemplate() {
        const url = URL.createObjectURL(new Blob([emptyTemplate()], { type: 'application/json' }));
        const link = Object.assign(document.createElement('a'), {
            href: url,
            download: 'plantilla-cuaderno-ingles.json',
        });
        link.click();
        URL.revokeObjectURL(url);
    }

    async function chooseFile(event: Event & { currentTarget: HTMLInputElement }) {
        const input = event.currentTarget;
        const file = input.files?.[0];
        // The same file can be chosen again after correcting it.
        input.value = '';
        if (!file) return;
        fileName = null;
        if (file.size > MAX_FILE_BYTES) {
            problem = READ_PROBLEMS.too_large;
            return;
        }
        try {
            pasted = await file.text();
        } catch {
            problem = 'No se pudo leer el archivo. Prueba a abrirlo y pegar su contenido.';
            return;
        }
        fileName = file.name;
        review();
    }

    function review(event?: SubmitEvent) {
        event?.preventDefault();
        const read = readImport(pasted, topic);
        if (!read.ok) {
            problem = READ_PROBLEMS[read.problem];
            pasteArea?.focus();
            return;
        }
        problem = null;
        const content = checkImport(read, Math.random);
        void show(() => {
            skipped = new Set();
            checked = content;
        });
    }

    function toggle(key: string, isIncluded: boolean) {
        const next = new Set(skipped);
        if (isIncluded) next.delete(key);
        else next.add(key);
        skipped = next;
    }

    async function confirm() {
        if (!checked || isSaving) return;
        isSaving = true;
        problem = null;
        try {
            const plan = planImport(checked, knowledge.current, skipped, Date.now());
            await knowledge.save(plan.changes);
            void show(() => (done = plan));
        } catch (error) {
            console.error(error);
            problem = 'No se pudo guardar. No se añadió nada; inténtalo de nuevo.';
        } finally {
            isSaving = false;
        }
    }

    async function undo() {
        if (!done) return;
        await knowledge.save(undoImport(done, Date.now()));
        notices.show({ message: 'Importación deshecha.' });
        void show(() => (done = null));
    }

    const startOver = () =>
        show(() => {
            done = null;
            checked = null;
            pasted = '';
            fileName = null;
        });
</script>

<div class="page">
    <div class="title">
        {#if stage === 'preview'}
            <button
                class="back"
                aria-label="Volver al texto"
                onclick={() => show(() => (checked = null))}
            >
                <Icon name="back" size={22} />
            </button>
        {:else}
            <a class="back" href={href.topics} aria-label="Volver a los temas">
                <Icon name="back" size={22} />
            </a>
        {/if}
        <h1 tabindex="-1" bind:this={heading}>{title}</h1>
    </div>

    {#if done}
        <div class="block">
            <p class="lead">Añadimos {describeCounts(done.counts)}.</p>
            <div class="actions">
                {#if done.lessons[0]}
                    <a class="button primary large" href={href.practice(done.lessons[0].id)}>
                        Practicar ahora
                    </a>
                {:else}
                    <a class="button primary large" href={href.vocabulary()}>Ver el vocabulario</a>
                {/if}
                <a class="button" href={href.topics}>Ver los temas</a>
            </div>
            {#if done.lessons.length > 1}
                <p class="note">
                    Las otras lecciones te esperan en su tema, en «Lecciones sin terminar».
                </p>
            {/if}
            <div class="actions">
                <button class="button plain" onclick={startOver}>Importar más</button>
                <button class="button plain danger" onclick={undo}>Deshacer la importación</button>
            </div>
        </div>
    {:else if preview && chosen}
        <div class="block">
            <p class="lead" role="status">
                {#if summary}
                    Se añadirán {summary}.
                {:else if hasAnythingNew}
                    No elegiste nada para importar.
                {:else}
                    No hay nada nuevo: ya tienes todo lo que se puede importar de este texto.
                {/if}
            </p>
            <p class="note">Todavía no se guardó nada. Quita la marca de lo que no quieras.</p>
        </div>

        {#each preview.topics as group (group.key)}
            {@const isIncluded = !skipped.has(group.key)}
            <section aria-labelledby={group.key}>
                <div class="block">
                    <label class="pick topic">
                        <input
                            type="checkbox"
                            checked={isIncluded}
                            onchange={(event) => toggle(group.key, event.currentTarget.checked)}
                        />
                        <h2 id={group.key}>{group.name ?? 'Palabras sin tema'}</h2>
                    </label>
                    {#if group.name}
                        <p class="note">
                            {group.isNew
                                ? 'Tema nuevo.'
                                : 'Ya tienes este tema: se añade a lo que tiene.'}
                        </p>
                    {/if}
                    {#each group.notes as note (note)}<p class="note">{note}</p>{/each}
                    {#if !group.words && group.lessons.length === 0 && group.rejected.length === 0}
                        <p>Este tema viene sin palabras ni lecciones.</p>
                    {/if}
                </div>

                <ul class="rows">
                    {#if group.words}
                        {@const { key, added, known } = group.words}
                        <li class="block">
                            <label class="pick">
                                <input
                                    type="checkbox"
                                    checked={!skipped.has(key)}
                                    disabled={!isIncluded || added.length === 0}
                                    onchange={(event) => toggle(key, event.currentTarget.checked)}
                                />
                                <span>
                                    {plural(added.length, 'palabra nueva', 'palabras nuevas')}
                                    {#if known.length > 0}
                                        <span class="note">
                                            {known.length === 1
                                                ? '1 ya la tenías'
                                                : `${known.length} ya las tenías`}
                                        </span>
                                    {/if}
                                </span>
                            </label>
                            {#if added.length > 0}
                                <details>
                                    <summary>Ver las palabras</summary>
                                    <ul class="words">
                                        {#each added.slice(0, MAX_LISTED) as word, index (index)}
                                            <li>
                                                <span lang="en">{word.english}</span>
                                                <span class="note">
                                                    {word.translations.join(', ')}
                                                </span>
                                            </li>
                                        {/each}
                                    </ul>
                                    {#if added.length > MAX_LISTED}
                                        <p class="note">Y {added.length - MAX_LISTED} más.</p>
                                    {/if}
                                </details>
                            {/if}
                        </li>
                    {/if}
                    {#each group.lessons as lesson, index (index)}
                        <li class="block">
                            {#if lesson.key}
                                {@const key = lesson.key}
                                <label class="pick">
                                    <input
                                        type="checkbox"
                                        checked={!skipped.has(key)}
                                        disabled={!isIncluded || lesson.added === 0}
                                        onchange={(event) =>
                                            toggle(key, event.currentTarget.checked)}
                                    />
                                    <span>
                                        <span class="lesson-title">{lesson.title}</span>
                                        <span class="note">
                                            Lección:
                                            {plural(
                                                lesson.added,
                                                'ejercicio nuevo',
                                                'ejercicios nuevos',
                                            )}{lesson.known > 0
                                                ? `, ${lesson.known} que ya tenías`
                                                : ''}
                                        </span>
                                    </span>
                                </label>
                            {:else}
                                <p class="unpicked">
                                    <span class="lesson-title">{lesson.title}</span>
                                    <span class="note">
                                        No se puede importar: no tiene ningún ejercicio válido.
                                    </span>
                                </p>
                            {/if}
                            {#if lesson.rejected.length > 0}
                                <details>
                                    <summary>
                                        {plural(
                                            lesson.rejected.length,
                                            'ejercicio no válido',
                                            'ejercicios no válidos',
                                        )}
                                    </summary>
                                    <ul class="rejected">
                                        {#each lesson.rejected.slice(0, MAX_LISTED) as item, i (i)}
                                            <li>
                                                <span class="quoted">{item.text}</span>
                                                <span class="note">{item.reason}</span>
                                            </li>
                                        {/each}
                                    </ul>
                                </details>
                            {/if}
                        </li>
                    {/each}
                    {#if group.rejected.length > 0}
                        <li class="block">
                            <details>
                                <summary>
                                    {plural(
                                        group.rejected.length,
                                        'palabra no válida',
                                        'palabras no válidas',
                                    )}
                                </summary>
                                <ul class="rejected">
                                    {#each group.rejected.slice(0, MAX_LISTED) as item, i (i)}
                                        <li>
                                            <span class="quoted">{item.text}</span>
                                            <span class="note">{item.reason}</span>
                                        </li>
                                    {/each}
                                </ul>
                                {#if group.rejected.length > MAX_LISTED}
                                    <p class="note">
                                        Y {group.rejected.length - MAX_LISTED} más.
                                    </p>
                                {/if}
                            </details>
                        </li>
                    {/if}
                </ul>
            </section>
        {/each}

        <div class="block">
            <div class="actions">
                <button
                    class="button primary large"
                    disabled={!hasChanges || isSaving}
                    onclick={confirm}
                >
                    Importar
                </button>
                <button class="button" onclick={() => show(() => (checked = null))}>
                    Volver al texto
                </button>
            </div>
            <FieldError message={problem} />
        </div>
    {:else}
        <div class="block">
            <p>
                Pide palabras y lecciones a otra IA, como ChatGPT, y tráelas a tu cuaderno. Todo se
                revisa en este dispositivo, también sin conexión.
            </p>
        </div>

        <section class="block" aria-labelledby="ask-title">
            <h2 id="ask-title">1. Pide el contenido</h2>
            <div class="field">
                <label for="import-topic">Tema <span class="optional">(opcional)</span></label>
                <input
                    id="import-topic"
                    type="text"
                    maxlength="120"
                    autocomplete="off"
                    bind:value={topic}
                    aria-describedby="import-topic-help"
                />
                <p class="note" id="import-topic-help">
                    Por ejemplo: en el aeropuerto, verbo to be.
                </p>
            </div>
            <fieldset class="choices three">
                <legend>Niveles <span class="optional">(si no eliges, todos)</span></legend>
                {#each DIFFICULTIES as level (level)}
                    <label class="choice">
                        <input type="checkbox" value={level} bind:group={levels} />
                        <span>{DIFFICULTY_NAMES[level]}</span>
                    </label>
                {/each}
            </fieldset>
            <fieldset class="choices">
                <legend>Qué incluir <span class="optional">(si no eliges, todo)</span></legend>
                {#each KIND_OPTIONS as [kind, { name }] (kind)}
                    <label class="choice">
                        <input type="checkbox" value={kind} bind:group={kinds} />
                        <span>{kind === 'lesson' ? 'Lecciones' : name}</span>
                    </label>
                {/each}
            </fieldset>
            <div class="field short">
                <label for="import-amount">Cantidad de cada cosa por nivel</label>
                <select id="import-amount" bind:value={amount}>
                    {#each AMOUNTS as value (value)}<option {value}>{value}</option>{/each}
                </select>
            </div>
            <div class="field">
                <label for="import-prompt">Texto para la otra IA</label>
                <textarea
                    id="import-prompt"
                    class="prompt"
                    rows="7"
                    readonly
                    spellcheck="false"
                    value={prompt}
                    bind:this={promptArea}></textarea>
            </div>
            <div class="actions">
                <button class="button" onclick={copyPrompt}>Copiar el texto</button>
                <button class="button plain" onclick={downloadTemplate}>
                    Descargar la plantilla vacía
                </button>
            </div>
            <!-- The live region exists before its content, otherwise it would not be announced. -->
            <p class="note" role="status">
                {#if copied === 'done'}
                    Copiado. Pégalo en el chat de la otra IA.
                {:else if copied === 'manual'}
                    No se pudo copiar solo. El texto quedó seleccionado: cópialo desde el menú.
                {/if}
            </p>
        </section>

        <form class="block" novalidate onsubmit={review} aria-labelledby="bring-title">
            <h2 id="bring-title">2. Trae la respuesta</h2>
            <div class="field">
                <label for="import-text">Pega aquí lo que respondió</label>
                <textarea
                    id="import-text"
                    rows="7"
                    spellcheck="false"
                    autocapitalize="off"
                    autocomplete="off"
                    bind:this={pasteArea}
                    bind:value={pasted}
                    oninput={() => ((problem = null), (fileName = null))}
                    aria-invalid={Boolean(problem)}
                    aria-describedby="import-text-help import-text-error"></textarea>
                <p class="note" id="import-text-help">
                    También sirve una lista, con una palabra por línea:
                    <span lang="en">apple</span> = manzana.
                    {topic.trim()
                        ? `Lo que no nombre un tema irá a «${topic.trim()}».`
                        : 'Si quieres guardarla en un tema, escríbelo arriba.'}
                </p>
                <FieldError id="import-text-error" message={problem} />
            </div>
            <div class="file">
                <label class="button">
                    Elegir un archivo
                    <input
                        class="visually-hidden"
                        type="file"
                        accept=".json,.txt,application/json,text/plain"
                        onchange={chooseFile}
                    />
                </label>
                <span class="note">
                    {fileName ? `Archivo: ${fileName}` : 'Un archivo .json o .txt'}
                </span>
            </div>
            <button class="button primary large">Revisar</button>
        </form>
    {/if}
</div>

<style>
    section:not(.block) {
        display: grid;
        gap: var(--gap);
    }
    form {
        gap: 1.25rem;
    }
    button.back {
        border: 0;
        background: none;
        color: var(--ink);
        cursor: pointer;
    }
    .lead {
        font-size: var(--size-l);
    }
    legend {
        margin-bottom: 0.5rem;
    }
    .three {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .three .choice {
        gap: 0.5rem;
        padding-inline: 0.625rem;
    }
    .short {
        max-width: 16rem;
    }
    .prompt {
        font-size: var(--size-s);
        line-height: 1.45;
    }
    .file {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem 0.75rem;
    }
    .file .button:has(:focus-visible) {
        outline: 3px solid var(--ink);
        outline-offset: 2px;
    }
    [role='status']:empty {
        display: none;
    }
    .rows > li {
        gap: 0.25rem;
        padding-block: 0.375rem 0.625rem;
    }
    .pick {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        min-height: var(--target);
        cursor: pointer;
        overflow-wrap: anywhere;
    }
    .pick .note,
    p .note {
        display: block;
    }
    .pick:has(:disabled) {
        cursor: default;
    }
    .lesson-title {
        font-weight: 600;
    }
    details {
        width: 100%;
    }
    /* Under the text of its row, past the checkbox. */
    .rows details,
    .unpicked {
        padding-left: 2rem;
    }
    .topic + .note {
        margin-top: -0.75rem;
    }
    summary {
        width: fit-content;
        padding-block: 0.625rem;
        color: var(--ink);
        cursor: pointer;
    }
    .words,
    .rejected {
        display: grid;
        gap: 0.5rem;
        padding-bottom: 0.5rem;
        overflow-wrap: anywhere;
    }
    .words li {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0 0.625rem;
    }
    .rejected .note {
        display: block;
    }
    .quoted {
        font-family: var(--serif);
    }
</style>
