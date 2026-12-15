import { expect, test } from 'bun:test';
import {
    chooseReasoning,
    modelReasoningSchema,
    type ReasoningRequest,
} from '../../src/ai/reasoning';

const choose = (reasoning: unknown, parameters = ['reasoning', 'structured_outputs']) =>
    chooseReasoning(modelReasoningSchema.parse(reasoning), parameters);

test.each([
    // Real entries of the public list.
    [
        'anthropic/claude-haiku-5.5',
        {
            mandatory: false,
            supported_efforts: ['max', 'xhigh', 'high', 'medium', 'low', 'none'],
            default_effort: 'medium',
        },
        { effort: 'low' },
    ],
    [
        'z-ai/glm-5.3:free',
        { mandatory: true, default_enabled: true, supported_efforts: ['max', 'high', 'low'] },
        { effort: 'low' },
    ],
    [
        'google/gemini-3.1-flash-image-preview',
        { mandatory: false, supported_efforts: ['high', 'minimal', 'none'] },
        { effort: 'minimal' },
    ],
    [
        'mistralai/mistral-medium-3-5',
        { mandatory: false, supported_efforts: ['high', 'none'] },
        { effort: 'none' },
    ],
    [
        'qwen/qwen3.8-flash-next',
        { mandatory: false, default_enabled: true, supports_max_tokens: true },
        { max_tokens: 1024 },
    ],
    ['qwen/qwen3-30b-a3b', { mandatory: false, default_enabled: true }, { enabled: false }],
    ['deepseek/deepseek-v3.2', { mandatory: false, default_enabled: false }, null],
    // Asking for `low` would turn on reasoning that is off: slower and dearer.
    [
        'off by default, with efforts',
        { mandatory: false, default_enabled: false, supported_efforts: ['high', 'low', 'none'] },
        null,
    ],
    ['qwen/qwen3-32b', { mandatory: false }, null],
    ['liquid/lfm', { mandatory: true }, null],
    ['sakana/fugu-ultra', { mandatory: true, supported_efforts: ['max', 'xhigh', 'high'] }, null],
    ['openrouter/free', undefined, null],
    // Other shapes the list allows.
    ['every effort accepted', { mandatory: true, supported_efforts: null }, { effort: 'low' }],
    ['an unknown shape', 'always', null],
    ['an unknown field type', { mandatory: 'yes', default_enabled: true }, null],
] as [string, unknown, ReasoningRequest | null][])('%s', (_name, reasoning, expected) => {
    expect(choose(reasoning)).toEqual(expected);
});

test('a model that does not list the parameter never gets it', () => {
    const reasoning = { mandatory: false, default_enabled: true, supported_efforts: ['low'] };
    expect(choose(reasoning, ['structured_outputs'])).toBeNull();
});
