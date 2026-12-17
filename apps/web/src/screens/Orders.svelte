<script lang="ts">
    import { onMount, untrack } from 'svelte';
    import type { ContentOrder, ContentTask } from '@lp/contracts';
    import ConfirmInline from '../components/ConfirmInline.svelte';
    import Elapsed from '../components/Elapsed.svelte';
    import FieldError from '../components/FieldError.svelte';
    import TaskMark from '../components/TaskMark.svelte';
    import type { OutboxEntry } from '../lib/queue/outbox';
    import { isPendingOrder } from '../lib/queue/polling';
    import { taskLabel, taskLine } from '../lib/queue/view';
    import { isSlow, runningText } from '../lib/queue/waits';
    import { href } from '../lib/route';
    import { connection } from '../lib/state/connection.svelte';
    import { orders } from '../lib/state/orders.svelte';

    let { focusId }: { focusId: string | null } = $props();

    const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

    // One clock for every row: retry countdowns and the long-wait notice read it.
    let now = $state(Date.now());
    onMount(() => {
        const timer = window.setInterval(() => (now = Date.now()), 1000);
        return () => window.clearInterval(timer);
    });

    let confirming = $state<string | null>(null);
    /** Failed actions, by order or task id, shown beside their button. */
    let problems = $state<Record<string, string | null>>({});

    const isOld = (order: ContentOrder) =>
        !isPendingOrder(order) && order.createdAt < now - WEEK_MS;
    const recent = $derived(orders.server.filter((order) => !isOld(order)));
    const older = $derived(orders.server.filter(isOld));
    const isEmpty = $derived(orders.server.length === 0 && orders.local.length === 0);

    // The list is open: what ended is seen now, also when it ends while the list is open.
    $effect(() => {
        const list = orders.server;
        untrack(() => orders.markEndedSeen(list));
    });

    const dayTime = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });
    const dayMonth = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });
    function when(at: number): string {
        const date = new Date(at);
        const isToday = date.toDateString() === new Date(now).toDateString();
        return `${isToday ? 'hoy' : dayMonth.format(date)}, ${dayTime.format(date)}`;
    }

    const ORDER_STATES: Record<ContentOrder['state'], string> = {
        queued: 'En cola',
        running: 'Preparando',
        done: 'Listo',
        failed: 'Algo falló',
        cancelled: 'Cancelado',
    };
    const orderState = (order: ContentOrder) =>
        isPendingOrder(order)
            ? `${ORDER_STATES[order.state]} · ${order.progress.finished} de ${order.progress.total}`
            : ORDER_STATES[order.state];

    /** Where a finished task's content is. */
    function contentOf(order: ContentOrder, task: ContentTask): string | null {
        const topicId = order.topic.id;
        if (task.kind === 'words' && task.items > 0 && topicId) return href.vocabulary(topicId);
        if (task.lessonIds.length === 1) return href.practice(task.lessonIds[0]!);
        return topicId && task.state === 'done' ? href.topic(topicId) : null;
    }

    async function act(key: string, run: () => Promise<string | null>) {
        problems[key] = null;
        problems[key] = await run();
    }

    const hasPending = (order: ContentOrder) =>
        order.tasks.some((task) => task.state === 'queued' || task.state === 'running');
    const failedCount = (order: ContentOrder) =>
        order.tasks.filter((task) => task.state === 'failed').length;
</script>

{#snippet focusable(id: string, name: string, topicId: string | null)}
    <h2 tabindex="-1" data-route-focus={id === focusId || undefined}>
        {#if topicId}<a href={href.topic(topicId)}>{name}</a>{:else}{name}{/if}
    </h2>
{/snippet}

{#snippet localOrder(entry: OutboxEntry)}
    <li class="order">
        <div class="block head">
            {@render focusable(
                entry.id,
                entry.topicName,
                'id' in entry.request.topic ? entry.request.topic.id : null,
            )}
            <p class="note">Pedido de {when(entry.createdAt)} · En el dispositivo</p>
        </div>
        <ul class="rows">
            {#each entry.request.kinds as kind (kind)}
                {#each entry.request.difficulties as difficulty (difficulty)}
                    <li class="in-margin task">
                        <TaskMark mark={entry.error ? 'failed' : 'device'} />
                        <div class="body">
                            <span>{taskLabel({ kind, difficulty })}</span>
                            <span class="note">
                                {entry.error ?? 'Se enviará al volver la conexión'}
                            </span>
                        </div>
                    </li>
                {/each}
            {/each}
        </ul>
        <div class="block">
            <button class="button plain" onclick={() => orders.removeLocal(entry.id)}>
                Quitar del dispositivo
            </button>
        </div>
    </li>
{/snippet}

{#snippet serverOrder(order: ContentOrder)}
    <li class="order">
        <div class="block head">
            {@render focusable(order.id, order.topic.name, order.topic.id)}
            <p class="note">Pedido de {when(order.createdAt)} · {orderState(order)}</p>
        </div>
        <ul class="rows">
            {#each order.tasks as task (task.id)}
                {@const line = taskLine(task, now)}
                {@const target = task.state === 'done' ? contentOf(order, task) : null}
                <li class="in-margin task">
                    <TaskMark mark={line.mark} />
                    <div class="body">
                        <span>{taskLabel(task)}</span>
                        {#if task.state === 'running'}
                            <span class="note">
                                {runningText(task)}
                                {#if task.startedAt}<Elapsed since={task.startedAt} />{/if}
                            </span>
                            {#if task.startedAt && isSlow(now - task.startedAt, task.estimatedMs)}
                                <span class="note">Está tardando más de lo normal.</span>
                            {/if}
                        {:else}
                            <span class="note">
                                {target ? `${line.text} · ` : line.text}
                                {#if target}
                                    <a href={target} onclick={() => orders.markSeen([order.id])}>
                                        Ver
                                    </a>
                                {/if}
                            </span>
                        {/if}
                        {#if task.state === 'failed'}
                            <button
                                class="button plain"
                                onclick={() =>
                                    act(task.id, () => orders.retryTask(order.id, task.id))}
                            >
                                Reintentar
                            </button>
                            <FieldError message={problems[task.id] ?? null} />
                        {/if}
                    </div>
                </li>
            {/each}
        </ul>
        {#if hasPending(order) || failedCount(order) > 1}
            <div class="block">
                {#if confirming === order.id}
                    <ConfirmInline
                        confirmLabel="Cancelar pedido"
                        keepLabel="Seguir preparando"
                        onconfirm={() => {
                            confirming = null;
                            void act(order.id, () => orders.cancel(order.id));
                        }}
                        oncancel={() => (confirming = null)}
                    >
                        ¿Cancelar lo que falta? Lo ya preparado se queda.
                    </ConfirmInline>
                {:else}
                    <div class="actions">
                        {#if failedCount(order) > 1}
                            <button
                                class="button"
                                onclick={() => act(order.id, () => orders.retry(order.id))}
                            >
                                Reintentar lo que falló
                            </button>
                        {/if}
                        {#if hasPending(order)}
                            <button class="button plain" onclick={() => (confirming = order.id)}>
                                Cancelar pedido
                            </button>
                        {/if}
                    </div>
                {/if}
                <FieldError message={problems[order.id] ?? null} />
            </div>
        {/if}
    </li>
{/snippet}

<div class="page">
    <div class="title">
        <h1 tabindex="-1">Pedidos</h1>
        <a class="button plain" href={href.prepare()}>Preparar contenido</a>
    </div>

    {#if connection.sync === 'offline'}
        <div class="block">
            <p class="note">Sin conexión: el estado puede no estar al día.</p>
        </div>
    {/if}
    <p class="visually-hidden" role="status">{orders.announcement}</p>

    {#if isEmpty}
        <div class="block">
            <p>No tienes pedidos.</p>
            <a class="button primary" href={href.prepare()}>Preparar contenido</a>
        </div>
    {:else}
        <ul class="orders">
            {#each orders.local as entry (entry.id)}{@render localOrder(entry)}{/each}
            {#each recent as order (order.id)}{@render serverOrder(order)}{/each}
        </ul>
        {#if older.length > 0}
            <details class="older">
                <summary class="block">Pedidos anteriores ({older.length})</summary>
                <ul class="orders">
                    {#each older as order (order.id)}{@render serverOrder(order)}{/each}
                </ul>
            </details>
        {/if}
    {/if}
</div>

<style>
    .orders {
        display: grid;
        gap: var(--gap-section);
    }
    .order {
        display: grid;
        gap: 0.75rem;
    }
    .head {
        gap: 0.125rem;
    }
    h2 {
        overflow-wrap: anywhere;
    }
    .task {
        padding-block: 0.625rem;
    }
    .body {
        display: grid;
        justify-items: start;
        gap: 0.125rem;
        min-width: 0;
        overflow-wrap: anywhere;
    }
    .body .button {
        min-height: 2.5rem;
    }
    summary {
        padding-block: 0.625rem;
        color: var(--ink);
        cursor: pointer;
    }
    .older[open] summary {
        margin-bottom: var(--gap);
    }
    /* Desktop: the action of a row sits at its right edge. */
    @media (min-width: 48rem) {
        .body {
            grid-template-columns: minmax(0, 1fr) auto;
            column-gap: 1rem;
        }
        .body > :not(.button) {
            grid-column: 1;
        }
        .body > .button {
            grid-column: 2;
            grid-row: 1 / span 2;
            align-self: center;
            margin: 0;
        }
    }
</style>
