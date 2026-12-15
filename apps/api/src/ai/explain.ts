import type { Explanation, Review } from '@lp/contracts';
import { emptyChanges, explanationSchema } from '@lp/contracts';
import { z } from 'zod';
import { OutputRejected } from './completion';
import { rowFields, type AiContext } from './context';
import { EXPLAIN_PROMPT } from './prompts';
import { createSingleFlight } from './single-flight';

const MIN_EXAMPLES = 2;
const MAX_EXAMPLES = 3;

const outputSchema = z.object({
    summary: z.string(),
    rule: z.string(),
    examples: z.array(z.object({ en: z.string(), es: z.string() })),
    isAnswerAcceptable: z.boolean(),
});
type Output = z.infer<typeof outputSchema>;

/** One explanation per review: later and concurrent requests get the stored one. */
export function createExplainer(ctx: AiContext) {
    const share = createSingleFlight<Explanation>();
    const stored = (userId: string, reviewId: string) =>
        ctx.store.snapshot(userId).explanations.find((row) => row.reviewId === reviewId);

    // Takes no request signal: the execution may be shared with requests that are still open.
    async function create(userId: string, review: Review): Promise<Explanation> {
        const output = await ctx.complete({
            name: 'explanation',
            schema: outputSchema,
            system: EXPLAIN_PROMPT,
            data: {
                prompt: review.prompt,
                expectedAnswers: review.expected,
                learnerAnswer: review.answer,
                direction: review.direction,
                localVerdict: review.verdict,
            },
            check: checkOutput,
        });
        const synced = stored(userId, review.id);
        if (synced) return synced;
        const explanation: Explanation = {
            ...rowFields(review.id, ctx.now()),
            reviewId: review.id,
            ...output,
        };
        ctx.store.apply(userId, { ...emptyChanges(), explanations: [explanation] });
        return explanation;
    }

    return async (userId: string, review: Review): Promise<Explanation> =>
        stored(userId, review.id) ??
        share(JSON.stringify([userId, review.id]), () => create(userId, review));
}

const contentSchema = explanationSchema.pick({
    summary: true,
    rule: true,
    examples: true,
    isAnswerAcceptable: true,
});

function checkOutput(output: Output, isFinal: boolean): Output {
    const examples = output.examples
        .filter((example) => example.en.trim() && example.es.trim())
        .slice(0, MAX_EXAMPLES);
    if (!output.summary.trim() || !output.rule.trim()) {
        throw new OutputRejected(['summary and rule cannot be empty.']);
    }
    if (examples.length < MIN_EXAMPLES && !isFinal) {
        throw new OutputRejected([`Give ${MIN_EXAMPLES} or ${MAX_EXAMPLES} complete examples.`]);
    }
    const parsed = contentSchema.safeParse({ ...output, examples });
    if (!parsed.success) throw new OutputRejected(['Some text is too long.']);
    return parsed.data;
}
