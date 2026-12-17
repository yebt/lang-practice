<script lang="ts">
    import { tick } from 'svelte';
    import Icon, { type IconName } from './components/Icon.svelte';
    import NoticeBar from './components/NoticeBar.svelte';
    import SyncStatus from './components/SyncStatus.svelte';
    import { href, type Route } from './lib/route';
    import { knowledge } from './lib/state/knowledge.svelte';
    import { notices } from './lib/state/notice.svelte';
    import { orders } from './lib/state/orders.svelte';
    import { router } from './lib/state/router.svelte';
    import { vocabularyView } from './lib/state/vocabulary-view.svelte';
    import EntryEditor from './screens/EntryEditor.svelte';
    import Home from './screens/Home.svelte';
    import Import from './screens/Import.svelte';
    import Mistakes from './screens/Mistakes.svelte';
    import Orders from './screens/Orders.svelte';
    import Practice from './screens/Practice.svelte';
    import Prepare from './screens/Prepare.svelte';
    import Settings from './screens/Settings.svelte';
    import TopicDetail from './screens/TopicDetail.svelte';
    import Topics from './screens/Topics.svelte';
    import Vocabulary from './screens/Vocabulary.svelte';

    const APP_NAME = 'Cuaderno de inglés';
    const TITLES: Record<Route['screen'], string> = {
        home: 'Inicio',
        vocabulary: 'Vocabulario',
        entry: 'Palabra',
        practice: 'Práctica',
        topics: 'Temas',
        topic: 'Tema',
        prepare: 'Preparar contenido',
        orders: 'Pedidos',
        import: 'Importar',
        mistakes: 'Errores',
        settings: 'Ajustes',
    };
    const NAV: { to: string; label: string; icon: IconName; screens: Route['screen'][] }[] = [
        { to: href.home, label: 'Inicio', icon: 'home', screens: ['home'] },
        {
            to: href.vocabulary(),
            label: 'Vocabulario',
            icon: 'book',
            screens: ['vocabulary', 'entry'],
        },
        {
            to: href.topics,
            label: 'Temas',
            icon: 'topics',
            screens: ['topics', 'topic', 'prepare', 'orders', 'import'],
        },
        { to: href.mistakes, label: 'Errores', icon: 'mistakes', screens: ['mistakes'] },
    ];

    const route = $derived(router.current);
    const isPractising = $derived(route.screen === 'practice');
    const settingsCurrent = $derived(route.screen === 'settings' ? 'page' : undefined);
    let isFirstRoute = true;

    $effect(() => {
        const { screen } = router.current;
        document.title = `${TITLES[screen]} · ${APP_NAME}`;
        if (isFirstRoute) {
            isFirstRoute = false;
            return;
        }
        // Without this, keyboard and screen reader users stay on the link of the previous page.
        void tick().then(() => {
            window.scrollTo(0, screen === 'vocabulary' ? vocabularyView.takeScroll() : 0);
            notices.leavePage();
            if (screen === 'practice') return;
            const target =
                document.querySelector<HTMLElement>('[data-route-focus]') ??
                document.querySelector<HTMLElement>('h1');
            target?.focus({ preventScroll: true });
        });
    });
</script>

<div class={['shell', { 'is-practising': isPractising }]}>
    {#if !isPractising}
        <header>
            <span class="brand">{APP_NAME}</span>
            <div class="header-end">
                <SyncStatus />
                <a
                    class="header-settings"
                    href={href.settings}
                    aria-label={TITLES.settings}
                    aria-current={settingsCurrent}
                >
                    <Icon name="settings" size={22} />
                </a>
            </div>
        </header>
        <nav aria-label="Principal">
            {#each NAV as item (item.to)}
                <a
                    class="nav-link"
                    href={item.to}
                    aria-current={item.screens.includes(route.screen) ? 'page' : undefined}
                >
                    <span class="nav-icon">
                        <Icon name={item.icon} size={22} />
                        {#if item.to === href.topics && orders.attention > 0}
                            <span class="badge" aria-hidden="true">{orders.attention}</span>
                        {/if}
                    </span>
                    <span class="nav-label">{item.label}</span>
                    {#if item.to === href.topics && orders.attention > 0}
                        <span class="visually-hidden">
                            , {orders.attention === 1 ? '1 pedido' : `${orders.attention} pedidos`}
                        </span>
                    {/if}
                </a>
            {/each}
            <!-- Phones reach it from the header, so the bottom bar keeps four items. -->
            <a class="nav-link nav-settings" href={href.settings} aria-current={settingsCurrent}>
                <Icon name="settings" size={22} />
                <span class="nav-label">{TITLES.settings}</span>
            </a>
        </nav>
    {/if}

    <main>
        {#if knowledge.isBroken}
            <div class="page">
                <div class="block">
                    <h1 tabindex="-1">No se pudo abrir tu cuaderno</h1>
                    <p>
                        El navegador no permite guardar datos aquí. Suele pasar en modo privado o
                        cuando el dispositivo no tiene espacio.
                    </p>
                    <button class="button" onclick={() => location.reload()}>
                        Intentar de nuevo
                    </button>
                </div>
            </div>
        {:else if knowledge.isReady}
            {#if route.screen === 'home'}
                <Home />
            {:else if route.screen === 'vocabulary'}
                <Vocabulary topicId={route.topicId} />
            {:else if route.screen === 'entry'}
                {#key route.entryId}<EntryEditor entryId={route.entryId} />{/key}
            {:else if route.screen === 'practice'}
                {#key route.lessonId}<Practice lessonId={route.lessonId} />{/key}
            {:else if route.screen === 'topics'}
                <Topics />
            {:else if route.screen === 'topic'}
                {#key route.topicId}<TopicDetail topicId={route.topicId} />{/key}
            {:else if route.screen === 'prepare'}
                {#key route.topicId}<Prepare topicId={route.topicId} />{/key}
            {:else if route.screen === 'orders'}
                <Orders focusId={route.orderId} />
            {:else if route.screen === 'import'}
                <Import />
            {:else if route.screen === 'settings'}
                <Settings />
            {:else}
                <Mistakes />
            {/if}
        {/if}
    </main>
    <NoticeBar />
</div>

<style>
    .shell {
        min-height: 100dvh;
        padding: 0 env(safe-area-inset-right, 0px)
            calc(var(--nav-height) + env(safe-area-inset-bottom, 0px))
            env(safe-area-inset-left, 0px);
        display: grid;
        grid-template-rows: auto 1fr;
    }
    .shell.is-practising {
        grid-template-rows: 1fr;
        padding-top: env(safe-area-inset-top, 0px);
        padding-bottom: 0;
    }
    header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        padding: env(safe-area-inset-top, 0px) 0.25rem 0 1rem;
        border-bottom: 1px solid var(--line);
        /* With large text the sync status folds to its icon; see SyncStatus. */
        container: header / inline-size;
    }
    .brand {
        min-width: 0;
        overflow: hidden;
        font-weight: 700;
        font-size: 0.9375rem;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .header-end {
        flex: none;
        display: flex;
        align-items: center;
        gap: 0.25rem;
    }
    .header-settings {
        flex: none;
        display: grid;
        place-items: center;
        width: var(--target);
        height: var(--target);
        color: var(--text-soft);
    }
    .header-settings:focus-visible {
        outline-offset: -3px;
    }
    .header-settings[aria-current] {
        color: var(--text);
        background: linear-gradient(var(--marker), var(--marker)) no-repeat center / 2rem 2rem;
    }
    main {
        min-width: 0;
        background: linear-gradient(var(--margin-line), var(--margin-line)) no-repeat var(--gutter)
            0 / 1px 100% var(--sheet);
    }
    nav {
        position: fixed;
        z-index: 1;
        inset: auto 0 0;
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        padding: 0 env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px)
            env(safe-area-inset-left, 0px);
        border-top: 1px solid var(--line);
        background: var(--paper);
    }
    .nav-link {
        display: grid;
        justify-items: center;
        align-content: center;
        gap: 0.125rem;
        min-width: 0;
        height: var(--nav-height);
        color: var(--text-soft);
        /* Four labels share a phone's width: with large text they stop growing before they overflow. */
        font-size: min(0.75rem, 3.4vw);
        text-decoration: none;
    }
    .nav-link:focus-visible {
        outline-offset: -3px;
    }
    .nav-link[aria-current] {
        color: var(--text);
        font-weight: 700;
    }
    .nav-link[aria-current] .nav-label {
        background: var(--marker);
    }
    .nav-settings {
        display: none;
    }
    .nav-icon {
        position: relative;
        display: grid;
    }
    .badge {
        position: absolute;
        inset: -0.375rem auto auto calc(100% - 0.5rem);
        min-width: 1.125rem;
        height: 1.125rem;
        padding-inline: 0.25rem;
        border-radius: 0.5625rem;
        background: var(--ink);
        color: var(--on-ink);
        font-size: 0.6875rem;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        line-height: 1.125rem;
        text-align: center;
    }
    .nav-label {
        padding-inline: 0.3em;
        line-height: 1.35;
    }

    @media (min-width: 60rem) {
        .shell {
            grid-template: auto 1fr / 15rem minmax(0, 48rem);
            padding-bottom: 0;
        }
        .shell.is-practising {
            grid-template: 1fr / minmax(0, 48rem);
            justify-content: center;
        }
        header {
            flex-direction: column;
            align-items: start;
            gap: 0;
            padding: 1.5rem 1.25rem 1rem;
            border: 0;
            container-type: normal;
        }
        .brand {
            font-size: 1.0625rem;
        }
        .header-settings {
            display: none;
        }
        nav {
            position: sticky;
            inset: 0 auto auto;
            grid-row: 2;
            grid-template-columns: 1fr;
            align-self: start;
            padding: 0 0.75rem;
            border: 0;
            background: none;
        }
        .nav-link {
            display: grid;
            grid-template-columns: auto 1fr;
            justify-items: start;
            align-items: center;
            gap: 0.75rem;
            height: var(--target);
            padding-inline: 0.5rem;
            font-size: 1rem;
        }
        main {
            grid-row: 1 / -1;
            grid-column: -2;
            border-inline: 1px solid var(--line);
        }
        .is-practising main {
            grid-row: auto;
        }
    }
    @media (hover: hover) and (pointer: fine) {
        .nav-link:hover {
            color: var(--ink);
        }
    }
</style>
