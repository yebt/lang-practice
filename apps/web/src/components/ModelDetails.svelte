<script lang="ts">
    import type { ModelOption } from '@lp/contracts';
    import { modelDetails } from '../lib/labels';
    import type { ModelKind } from '../lib/model-settings';

    let { kind, model }: { kind: ModelKind; model: ModelOption } = $props();
</script>

<div class="model">
    <p class="name">{model.name}</p>
    <p class="note">{model.id}</p>
    {#each modelDetails(kind, model) as line (line)}<p class="note">{line}</p>{/each}
</div>

<style>
    .model {
        min-width: 0;
        overflow-wrap: anywhere;
    }
    /* Beside a button on a phone, balanced lines would waste the little width there is. */
    .model p {
        text-wrap: wrap;
    }
    .name {
        font-weight: 600;
        line-height: 1.35;
    }
</style>
