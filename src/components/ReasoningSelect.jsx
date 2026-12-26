/* eslint-disable react/prop-types */
import React from 'react';
import { Brain } from 'lucide-react';
import { useChatStore } from '../store/useChatStore';
import { getReasoningOptions, REASONING_LABELS } from '../services/reasoning';

/** Reasoning level of the selected model. Renders nothing when the model leaves no choice. */
export default function ReasoningSelect({ provider, model, disabled }) {
    const stored = useChatStore(state => state.reasoningLevels[`${provider}/${model?.id}`]);
    const setReasoningLevel = useChatStore(state => state.setReasoningLevel);
    const options = getReasoningOptions(model, provider);
    if (!options) return null;

    const level = options.levels.includes(stored) ? stored : '';
    const defaultLabel = options.defaultLevel ? `Default (${REASONING_LABELS[options.defaultLevel].toLowerCase()})` : 'Default';
    const title = `Reasoning: ${level ? REASONING_LABELS[level] : defaultLabel}`;

    return (
        <div title={title} className={`relative p-2 flex items-center gap-1 rounded-sm transition-colors focus-within:ring-1 focus-within:ring-brand-cyan ${level ? 'text-brand-cyan hover:text-cyan-400' : 'text-gray-400 hover:text-gray-200'}`}>
            <Brain size={20} aria-hidden="true" />
            {level && <span aria-hidden="true" className="text-[10px]">{REASONING_LABELS[level]}</span>}
            {/* The native list opens above the panel edge, which a custom one cannot do in a sidebar. */}
            <select aria-label="Reasoning level" value={level} disabled={disabled}
                onChange={(e) => setReasoningLevel(provider, model.id, e.target.value)}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer bg-brand-input text-gray-100">
                <option value="">{defaultLabel}</option>
                {options.levels.map(value => <option key={value} value={value}>{REASONING_LABELS[value]}</option>)}
            </select>
        </div>
    );
}
