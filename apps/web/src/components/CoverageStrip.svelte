<script lang="ts">
    import type { Coverage } from '@lp/contracts';
    import { DIFFICULTY_NAMES, levelNote } from '../lib/labels';

    let { coverage }: { coverage: Coverage } = $props();
</script>

<ul class="strip">
    {#each coverage.levels as level (level.difficulty)}
        <li>
            <span class="name">{DIFFICULTY_NAMES[level.difficulty]}</span>
            <span class="track" aria-hidden="true">
                <span class="fill" style:width={`${level.isApplicable ? level.ratio * 100 : 0}%`}
                ></span>
            </span>
            <span class="note">{levelNote(level)}</span>
        </li>
    {/each}
</ul>

<style>
    .strip {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 0.75rem;
        width: 100%;
        max-width: 34rem;
    }
    li {
        display: grid;
        gap: 0.25rem;
    }
    .name {
        font-size: var(--size-s);
    }
    .track {
        height: 0.5rem;
        border: 1px solid var(--control);
        border-radius: 2px;
        overflow: hidden;
    }
    .fill {
        display: block;
        height: 100%;
        background: var(--ink);
    }
</style>
