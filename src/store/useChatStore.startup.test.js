import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/historyClient', async (importOriginal) => ({
    ...await importOriginal(),
    getHistoryStatus: vi.fn(async () => ({ enabled: false })),
}));

const originalGet = chrome.storage.local.get;
const saved = { sessions: [{ id: 'a', title: 'Saved chat', messages: [] }], currentSessionId: 'a', messages: [] };
const blob = (state = saved, version = 5) => ({ 'tacit-storage': JSON.stringify({ state, version }) });
const nextTask = () => new Promise(resolve => setTimeout(resolve, 0));
const savedState = () => JSON.parse(chrome.storage.local.set.mock.lastCall[0]['tacit-storage']).state;

async function startStore(read) {
    chrome.storage.local.get = vi.fn(read);
    chrome.storage.local.set.mockClear();
    vi.resetModules();
    const { useChatStore } = await import('./useChatStore');
    return useChatStore;
}

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => {
    chrome.storage.local.get = originalGet;
    delete chrome.runtime.lastError;
    vi.restoreAllMocks();
});

describe('saved chats while the panel starts', () => {
    it('writes nothing until they are read, so closing the panel early cannot erase them', async () => {
        let finishRead;
        const store = await startStore((keys, callback) => { finishRead = () => callback(blob()); });

        // The panel empties the model list as soon as it is mounted.
        store.getState().setAvailableModels([]);
        await nextTask();
        expect(chrome.storage.local.set).not.toHaveBeenCalled();

        finishRead();
        await vi.waitFor(() => expect(store.persist.hasHydrated()).toBe(true));
        store.getState().setModel('mock-model');
        await vi.waitFor(() => expect(chrome.storage.local.set).toHaveBeenCalled());
        expect(savedState()).toMatchObject({ model: 'mock-model', sessions: saved.sessions });
    });

    it.each([
        ['is truncated', { 'tacit-storage': JSON.stringify({ state: saved, version: 5 }).slice(0, -20) }],
        ['cannot be migrated', blob({ ...saved, customBaseUrl: 42 }, 0)],
    ])('leaves a saved value that %s in place', async (_, stored) => {
        const store = await startStore((keys, callback) => callback(stored));
        await nextTask();
        expect(store.persist.hasHydrated()).toBe(false);

        store.getState().setAvailableModels([]);
        await nextTask();
        expect(chrome.storage.local.set).not.toHaveBeenCalled();
    });

    it('saves migrated settings at once', async () => {
        await startStore((keys, callback) => callback(blob(saved, 4)));
        await vi.waitFor(() => expect(chrome.storage.local.set).toHaveBeenCalled());
        expect(savedState().sessions).toEqual(saved.sessions);
    });

    it('reports a failed read and loads them on retry', async () => {
        const store = await startStore((keys, callback) => {
            chrome.runtime.lastError = { message: 'Storage unavailable' };
            callback({});
            delete chrome.runtime.lastError;
        });
        await store.getState().hydrateHistory();
        expect(store.getState()).toMatchObject({ historyLoaded: false, historyWriteError: 'Storage unavailable' });

        chrome.storage.local.get = vi.fn((keys, callback) => callback(blob()));
        await store.getState().hydrateHistory();
        expect(store.getState()).toMatchObject({ historyLoaded: true, historyWriteError: null, sessions: saved.sessions });
    });
});
