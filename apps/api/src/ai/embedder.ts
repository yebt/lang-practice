import { z } from 'zod';
import type { Embedder } from '../ports';
import { invalidOutput } from './completion';
import type { Transport } from './openrouter';

const BATCH_SIZE = 64;

const responseSchema = z.object({
    data: z.array(z.object({ index: z.number().int(), embedding: z.array(z.number()).min(1) })),
});

export function createEmbedder(transport: Transport, model: string): Embedder {
    async function embedBatch(input: string[]): Promise<Float32Array[]> {
        const parsed = responseSchema.safeParse(await transport('/embeddings', { model, input }));
        const byIndex = new Map(parsed.data?.data.map((row) => [row.index, row.embedding]));
        return input.map((_, index) => {
            const embedding = byIndex.get(index);
            if (!embedding) throw invalidEmbeddings();
            return Float32Array.from(embedding);
        });
    }

    return {
        model,
        async embed(texts) {
            const vectors: Float32Array[] = [];
            for (let start = 0; start < texts.length; start += BATCH_SIZE) {
                vectors.push(...(await embedBatch(texts.slice(start, start + BATCH_SIZE))));
            }
            if (vectors.some((v) => v.length !== vectors[0]!.length)) throw invalidEmbeddings();
            return vectors;
        },
    };
}

const invalidEmbeddings = () =>
    invalidOutput('El modelo de embeddings devolvió una respuesta no válida.');
