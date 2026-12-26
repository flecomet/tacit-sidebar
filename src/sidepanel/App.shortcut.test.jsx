import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { useChatStore } from '../store/useChatStore';

vi.mock('../services/modelService', () => ({
    fetchModels: vi.fn().mockResolvedValue([{ id: 'local-model', name: 'Local Model' }]),
    getModelCategory: vi.fn(() => 'General'),
}));

let platformSpy;
const onPlatform = (value) => { platformSpy = vi.spyOn(window.navigator, 'platform', 'get').mockReturnValue(value); };
// fireEvent returns false when the page prevented the browser's own action.
const press = (init) => fireEvent.keyDown(document.body, { key: 'o', shiftKey: true, ...init });
const chats = () => useChatStore.getState().sessions.length;

describe('new chat shortcut', () => {
    beforeEach(async () => {
        useChatStore.setState({ providerMode: 'local', model: 'local-model' });
        render(<App />);
        await waitFor(() => expect(screen.getByTitle(/^New Chat/).disabled).toBe(false));
        await act(async () => { await useChatStore.getState().addMessage({ role: 'user', content: 'earlier question' }); });
    });
    afterEach(() => platformSpy.mockRestore());

    it.each([
        ['Cmd+Shift+O on a Mac', 'MacIntel', { metaKey: true }],
        ['Ctrl+Shift+O on Windows', 'Win32', { ctrlKey: true, key: 'O' }],
        ['Ctrl+Shift+O on Linux', 'Linux x86_64', { ctrlKey: true, key: 'O' }],
    ])('%s opens an empty chat with the cursor in the message box', (_, platform, init) => {
        onPlatform(platform);
        const before = chats();
        expect(press(init)).toBe(false);
        expect(chats()).toBe(before + 1);
        expect(useChatStore.getState().messages).toEqual([]);
        expect(document.activeElement).toBe(screen.getByPlaceholderText('Ask... (type / for prompts)'));
    });

    it.each([
        ['the other platform modifier', { ctrlKey: true }],
        ['no Shift', { metaKey: true, shiftKey: false }],
        ['Option added', { metaKey: true, altKey: true }],
        ['another letter', { metaKey: true, key: 'p' }],
    ])('ignores %s', (_, init) => {
        onPlatform('MacIntel');
        const before = chats();
        expect(press(init)).toBe(true);
        expect(chats()).toBe(before);
    });

    it('creates no chat behind the open settings', () => {
        onPlatform('MacIntel');
        const before = chats();
        fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
        expect(press({ metaKey: true })).toBe(false);
        expect(chats()).toBe(before);
    });
});
