<script lang="ts">
    import type { ContentOrder } from '@lp/contracts';
    import { conceptMastery } from '@lp/engine';
    import TaskMark from '../components/TaskMark.svelte';
    import { compactPercent, plural } from '../lib/labels';
    import { isPendingOrder } from '../lib/queue/polling';
    import type { TaskMark as Mark } from '../lib/queue/view';
    import { href } from '../lib/route';
    import { knowledge } from '../lib/state/knowledge.svelte';
    import { orders } from '../lib/state/orders.svelte';

    const ORDERS_SHOWN = 3;

    const k = $derived(knowledge.current);
    const topics = $derived.by(() => {
        const mastery = conceptMastery(k);
        return k.topics
            .toSorted((a, b) => a.name.localeCompare(b.name, 'es'))
            .map((topic) => {
                const concepts = k.concepts.filter((concept) => concept.topicId === topic.id);
                const known = concepts.reduce((sum, row) => sum + (mastery.get(row.id) ?? 0), 0);
                return {
                    topic,
                    wordCount: k.senses.filter((row) => row.topicIds.includes(topic.id)).length,
                    lessonCount: k.lessons.filter((row) => row.topicId === topic.id).length,
                    mastery: concepts.length > 0 ? known / concepts.length : null,
                };
            });
    });

    /** Only what is still on its way or ended without being seen. */
    const shownOrders = $derived.by(() => {
        const rows: { id: string; name: string; mark: Mark; state: string }[] = [
            ...orders.local.map((entry) => ({
                id: entry.id,
                name: entry.topicName,
                mark: (entry.error ? 'failed' : 'device') as Mark,
                state: entry.error ? 'No se pudo enviar' : 'En el dispositivo',
            })),
            ...orders.server
                .filter(
                    (order) =>
                        isPendingOrder(order) ||
                        (order.state !== 'cancelled' && !orders.seen.has(order.id)),
                )
                .map((order) => ({
                    id: order.id,
                    name: order.topic.name,
                    mark: markOf(order),
                    state: stateOf(order),
                })),
        ];
        return { rows: rows.slice(0, ORDERS_SHOWN), total: rows.length };
    });

    function markOf(order: ContentOrder): Mark {
        if (order.state === 'running') return 'running';
        return order.state;
    }
    function stateOf(order: ContentOrder): string {
        const { finished, total } = order.progress;
        if (order.state === 'running') return `Preparando · ${finished} de ${total}`;
        if (order.state === 'queued') return 'En cola';
        return order.state === 'done' ? 'Listo' : 'Algo falló';
    }
</script>

<div class="page">
    <div class="title">
        <h1 tabindex="-1">Temas</h1>
        {#if topics.length > 0}
            <a class="button primary" href={href.prepare()}>Preparar contenido</a>
        {/if}
    </div>

    {#if shownOrders.total > 0}
        <section aria-labelledby="orders-title">
            <div class="block heading">
                <h2 id="orders-title">Pedidos</h2>
                <a href={href.orders()}>Ver todos</a>
            </div>
            <ul class="rows">
                {#each shownOrders.rows as row (row.id)}
                    <li class="in-margin order">
                        <TaskMark mark={row.mark} />
                        <a href={href.orders(row.id)}>
                            {row.name}
                            <span class="note">{row.state}</span>
                        </a>
                    </li>
                {/each}
            </ul>
        </section>
    {/if}

    <section aria-labelledby="topics-title">
        <div class="block"><h2 id="topics-title">Tus temas</h2></div>
        {#if topics.length === 0}
            <div class="block">
                <p>Aún no tienes temas.</p>
                <a class="button primary large" href={href.prepare()}>Preparar tu primer tema</a>
            </div>
        {:else}
            <ul class="rows">
                {#each topics as { topic, wordCount, lessonCount, mastery } (topic.id)}
                    <li class="in-margin topic">
                        <span class="figure">
                            {#if mastery === null}
                                <span aria-hidden="true">—</span>
                            {:else}
                                <span class="visually-hidden">Dominio</span>
                                {compactPercent(mastery)}
                            {/if}
                        </span>
                        <div>
                            <a class="name" href={href.topic(topic.id)}>{topic.name}</a>
                            <p class="note">
                                {plural(wordCount, 'palabra', 'palabras')}, {plural(
                                    lessonCount,
                                    'lección',
                                    'lecciones',
                                )}{mastery === null ? ', sin plan' : ''}
                            </p>
                        </div>
                    </li>
                {/each}
            </ul>
        {/if}
    </section>

    <div class="block">
        <p class="note">
            ¿Tienes contenido hecho con otra IA? <a href={href.import}>Impórtalo</a>
        </p>
    </div>
</div>

<style>
    section {
        display: grid;
        gap: var(--gap);
    }
    .heading {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        justify-content: space-between;
        gap: 0.5rem 1rem;
    }
    .heading a {
        padding-block: 0.625rem;
        margin-block: -0.625rem;
    }
    .rows {
        max-width: calc(var(--content) + 62ch + var(--edge));
    }
    .order a {
        display: grid;
        padding-block: 0.625rem;
        text-decoration: none;
        overflow-wrap: anywhere;
    }
    .order a .note {
        text-decoration: none;
    }
    .order :global(.mark) {
        padding-top: 0.75rem;
    }
    .topic {
        padding-block: 0.25rem 0.625rem;
    }
    .figure {
        padding-top: 0.75rem;
        color: var(--text-soft);
        font-size: var(--size-s);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
    }
    .name {
        display: inline-block;
        padding-block: 0.625rem 0.125rem;
        font-size: var(--size-l);
        font-weight: 600;
        line-height: 1.3;
        overflow-wrap: anywhere;
    }
</style>
