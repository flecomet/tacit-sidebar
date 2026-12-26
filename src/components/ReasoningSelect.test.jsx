import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ReasoningSelect from './ReasoningSelect';
import { useChatStore } from '../store/useChatStore';

const model = { id: 'gpt', reasoning: { supported_efforts: ['high', 'low', 'none'], default_effort: 'low' } };

describe('ReasoningSelect', () => {
    beforeEach(() => useChatStore.setState({ reasoningLevels: {} }));

    it('lists the levels of the model and stores the choice for it', () => {
        render(<ReasoningSelect provider="openai" model={model} />);
        const select = screen.getByRole('combobox', { name: 'Reasoning level' });
        expect([...select.options].map(o => o.text)).toEqual(['Default (low)', 'Off', 'Low', 'High']);
        fireEvent.change(select, { target: { value: 'none' } });
        expect(useChatStore.getState().reasoningLevels).toEqual({ 'openai/gpt': 'none' });
        expect(select.value).toBe('none');
    });

    it('shows the default when the stored level is no longer offered', () => {
        useChatStore.setState({ reasoningLevels: { 'openai/gpt': 'max' } });
        render(<ReasoningSelect provider="openai" model={model} />);
        expect(screen.getByRole('combobox').value).toBe('');
    });

    it('is absent for a model without a choice', () => {
        const { container } = render(<ReasoningSelect provider="openai" model={{ id: 'gpt-4.1' }} />);
        expect(container.innerHTML).toBe('');
    });
});
