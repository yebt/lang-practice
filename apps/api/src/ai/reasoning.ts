import { z } from 'zod';

/** What a chat request asks for; models reason at their own, usually slow, default without it. */
export type ReasoningRequest =
    { effort: 'low' | 'minimal' | 'none' } | { max_tokens: number } | { enabled: false };

/** Null when there is nothing to ask for. */
export type ReasoningFor = (model: string) => Promise<ReasoningRequest | null>;

/** `low` goes before `none`: a wrong exercise teaches something wrong. */
const EFFORTS = ['low', 'minimal', 'none'] as const;
const SMALL_BUDGET = 1024;

/** The `reasoning` of an entry of OpenRouter's model list. */
export const modelReasoningSchema = z
    .object({
        mandatory: z.boolean().optional(),
        default_enabled: z.boolean().optional(),
        /** Null accepts every effort; absent, there is none to choose. */
        supported_efforts: z.array(z.string()).nullish(),
        supports_max_tokens: z.boolean().optional(),
    })
    .nullish()
    .catch(null);

/** The least reasoning the model accepts that still checks what it writes. */
export function chooseReasoning(
    reasoning: z.infer<typeof modelReasoningSchema>,
    supportedParameters: string[],
): ReasoningRequest | null {
    // Requests demand providers that support every parameter, so an unsupported one would fail.
    if (!reasoning || !supportedParameters.includes('reasoning')) return null;
    // Off already, and any request would turn it on.
    if (reasoning.mandatory !== true && reasoning.default_enabled === false) return null;
    const { supported_efforts: efforts } = reasoning;
    const effort = EFFORTS.find((option) => efforts === null || efforts?.includes(option));
    if (effort) return { effort };
    if (reasoning.supports_max_tokens) return { max_tokens: SMALL_BUDGET };
    const canBeDisabled = reasoning.mandatory === false && reasoning.default_enabled === true;
    return canBeDisabled ? { enabled: false } : null;
}
