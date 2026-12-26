import { describe, it, expect } from 'vitest';
import { getReasoningOptions, getReasoningFields } from './reasoning';

const yes = { supported: true };
const no = { supported: false };
const haiku55 = { maxOutputTokens: 128000, capabilities: { effort: { ...yes, low: yes, medium: yes, high: yes, xhigh: yes, max: yes }, thinking: { types: { enabled: no, adaptive: yes, disabled: yes } } } };
const opus56 = { ...haiku55, capabilities: { ...haiku55.capabilities, thinking: { types: { enabled: no, adaptive: yes, disabled: no } } } };
const haiku45 = { maxOutputTokens: 8192, capabilities: { effort: no, thinking: { types: { enabled: yes, adaptive: no, disabled: yes } } } };
const luna = { reasoning: { mandatory: false, supported_efforts: ['max', 'xhigh', 'high', 'medium', 'low', 'none'], default_effort: 'medium' } };

describe('getReasoningOptions', () => {
    it.each([
        ['anthropic', haiku55, ['none', 'low', 'medium', 'high', 'xhigh', 'max']],
        ['anthropic', opus56, ['low', 'medium', 'high', 'xhigh', 'max']],
        ['anthropic', haiku45, ['none', 'on']],
        ['openrouter', luna, ['none', 'low', 'medium', 'high', 'xhigh', 'max']],
        ['openrouter', { reasoning: { mandatory: false } }, ['none', 'on']],
        ['openai', luna, ['none', 'low', 'medium', 'high', 'xhigh']],
        ['google', { thinking: true, reasoning: { mandatory: true, supported_efforts: ['high', 'medium', 'low'] } }, ['low', 'medium', 'high']],
        ['google', { thinking: true, reasoning: { supported_efforts: ['high', 'minimal', 'none'] } }, ['minimal', 'high']],
        ['google', { thinking: true, reasoning: { mandatory: false, default_enabled: false } }, ['minimal', 'high']],
        ['google', { thinking: true }, ['low', 'medium', 'high']],
    ])('lists the levels of a %s model', (provider, model, levels) => {
        expect(getReasoningOptions(model, provider).levels).toEqual(levels);
    });

    it.each([
        ['openrouter', { reasoning: { mandatory: true } }],
        ['openrouter', {}],
        ['openai', {}],
        ['google', { thinking: false }],
        ['local', luna],
        ['openai', undefined],
    ])('offers nothing for a %s model without a choice', (provider, model) => {
        expect(getReasoningOptions(model, provider)).toBeNull();
    });

    it('names the default level when the catalogue states one', () => {
        expect(getReasoningOptions(luna, 'openai').defaultLevel).toBe('medium');
        expect(getReasoningOptions(haiku55, 'anthropic').defaultLevel).toBeNull();
    });
});

describe('getReasoningFields', () => {
    it.each([
        ['openrouter', luna, 'none', {}, { reasoning: { enabled: false } }],
        ['openrouter', luna, 'high', {}, { reasoning: { effort: 'high' } }],
        ['openai', luna, 'none', {}, { reasoning_effort: 'none' }],
        ['openai', luna, 'low', { endpoint: 'responses' }, { reasoning: { effort: 'low' } }],
        ['google', { thinking: true }, 'low', {}, { thinkingConfig: { thinkingLevel: 'low' } }],
        ['anthropic', haiku55, 'none', {}, { thinking: { type: 'disabled' } }],
        ['anthropic', haiku55, 'low', {}, { thinking: { type: 'adaptive' }, output_config: { effort: 'low' }, max_tokens: 16384 }],
        ['anthropic', haiku45, 'on', {}, { thinking: { type: 'enabled', budget_tokens: 4096 }, max_tokens: 8192 }],
    ])('builds the %s fields', (provider, model, level, extra, fields) => {
        expect(getReasoningFields({ provider, model, level, ...extra })).toEqual(fields);
    });

    it('sends nothing for the default level or a level the model does not take', () => {
        expect(getReasoningFields({ provider: 'openai', model: luna, level: undefined })).toEqual({});
        expect(getReasoningFields({ provider: 'openai', model: luna, level: 'max' })).toEqual({});
        expect(getReasoningFields({ provider: 'anthropic', model: opus56, level: 'none' })).toEqual({});
    });
});
