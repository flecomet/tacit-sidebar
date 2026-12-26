/** Reasoning levels a model accepts, and the request fields each provider expects for them. Pure. */

const ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
export const REASONING_LABELS = {
    none: 'Off', on: 'On', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max',
};
// Thinking tokens count towards max_tokens on Anthropic, so the usual 4,096 would cut the answer short.
const ANTHROPIC_MAX_TOKENS = 16384;
const ANTHROPIC_BUDGET = 4096;

const ordered = (levels) => ORDER.filter(level => levels.includes(level));

const anthropicLevels = ({ effort, thinking } = {}) => {
    const efforts = ORDER.filter(level => effort?.[level]?.supported);
    const off = thinking?.types?.disabled?.supported ? ['none'] : [];
    if (efforts.length) return [...off, ...efforts];
    return thinking?.types?.enabled?.supported ? [...off, 'on'] : [];
};

const levelsFor = (model, provider) => {
    if (provider === 'anthropic') return anthropicLevels(model.capabilities);
    const catalogue = model.reasoning;
    const efforts = ordered(catalogue?.supported_efforts || []);
    if (provider === 'openrouter') {
        return efforts.length ? efforts : catalogue && !catalogue.mandatory ? ['none', 'on'] : [];
    }
    // The catalogue lists 'max' for models whose Chat Completions endpoint refuses it.
    if (provider === 'openai') return efforts.filter(level => level !== 'max');
    if (provider === 'google') {
        if (!model.thinking) return [];
        const known = efforts.filter(level => ['minimal', 'low', 'medium', 'high'].includes(level));
        if (known.length) return known;
        // Listed without efforts: Gemma, which takes these two. Not listed: the levels every Gemini model accepts.
        return catalogue ? ['minimal', 'high'] : ['low', 'medium', 'high'];
    }
    return [];
};

/** { levels, defaultLevel } for a model whose reasoning can be set, else null. defaultLevel is null when unknown. */
export const getReasoningOptions = (model, provider) => {
    if (!model) return null;
    const levels = levelsFor(model, provider);
    if (levels.length < 2) return null;
    const stated = model.reasoning?.default_effort;
    return { levels, defaultLevel: levels.includes(stated) ? stated : null };
};

/** Request fields for a level, or {} to leave the provider's default. `endpoint` is 'responses' for OpenAI web search. */
export const getReasoningFields = ({ provider, model, level, endpoint = 'chat' }) => {
    if (!level || !getReasoningOptions(model, provider)?.levels.includes(level)) return {};
    switch (provider) {
        case 'openrouter':
            return { reasoning: level === 'on' ? { enabled: true } : level === 'none' ? { enabled: false } : { effort: level } };
        case 'openai':
            return endpoint === 'responses' ? { reasoning: { effort: level } } : { reasoning_effort: level };
        case 'google':
            return { thinkingConfig: { thinkingLevel: level } };
        case 'anthropic': {
            if (level === 'none') return { thinking: { type: 'disabled' } };
            const adaptive = model.capabilities?.thinking?.types?.adaptive?.supported;
            return {
                thinking: adaptive ? { type: 'adaptive' } : { type: 'enabled', budget_tokens: ANTHROPIC_BUDGET },
                ...(level === 'on' ? {} : { output_config: { effort: level } }),
                max_tokens: Math.min(model.maxOutputTokens || ANTHROPIC_MAX_TOKENS, ANTHROPIC_MAX_TOKENS),
            };
        }
        default:
            return {};
    }
};
