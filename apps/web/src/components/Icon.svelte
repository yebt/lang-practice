<script module lang="ts">
    const PATHS = {
        home: 'M4 11.5 12 4.5l8 7M6 10v9.5h12V10M10 19.5v-5h4v5',
        book: 'M12 6.5C10 5 7 4.5 3.5 4.5v13.5c3.5 0 6.5.5 8.5 2 2-1.5 5-2 8.5-2V4.5C17 4.5 14 5 12 6.5Zm0 0V20',
        topics: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
        mistakes: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19 4 20ZM13.5 7l3.5 3.5M13 20h7',
        settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
        back: 'M19 12H5M11 6l-6 6 6 6',
        check: 'M5 12.5l4.5 4.5L19 7',
        cross: 'M6 6l12 12M18 6 6 18',
        chevron: 'M6 9.5l6 6 6-6',
        almost: 'M4 14c2.5-5 5-5 8-2s5.5 3 8-2',
        plus: 'M12 5v14M5 12h14',
        clock: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 7.5V12l3 2',
        upload: 'M12 20V9M7 13.5 12 8.5l5 5M5 4.5h14',
        dash: 'M7 12h10',
        alert: 'M12 8v5M12 16.5v.01M12 3.5 21 19.5H3L12 3.5Z',
        info: 'M12 11v5.5M12 7.5v.01M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z',
        cloud: 'M7 18.5a4 4 0 0 1-.5-8A5.5 5.5 0 0 1 17 9.5a4.5 4.5 0 0 1 0 9H7Z',
        cloudOff:
            'M4 4l16 16M9 5.8A5.5 5.5 0 0 1 17 9.5a4.5 4.5 0 0 1 3 7.5M15 18.5H7a4 4 0 0 1-.5-8',
    };
    export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
    let { name, size = 20 }: { name: IconName; size?: number } = $props();
</script>

<svg
    class="icon"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
>
    <path d={PATHS[name]} />
</svg>

<style>
    svg {
        flex: none;
    }
</style>
