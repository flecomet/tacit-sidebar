import { vi, describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';

describe('Background Script - Local CORS', () => {
    let updateLocalCORS;
    // Vitest clears mock calls before each test, so registrations made at import are kept here.
    let installedListeners;
    let startupListeners;

    beforeAll(async () => {
        // Mock chrome API globally BEFORE importing the file
        global.chrome = {
            declarativeNetRequest: {
                updateDynamicRules: vi.fn().mockResolvedValue(),
            },
            runtime: {
                getURL: (path) => `chrome-extension://mock-id/${path}`,
                onInstalled: { addListener: vi.fn() },
                onStartup: { addListener: vi.fn() },
                onMessage: { addListener: vi.fn() }
            },
            sidePanel: {
                setPanelBehavior: vi.fn().mockResolvedValue()
            }
        };

        // Dynamically import the module after mocking
        const module = await import('./index');
        updateLocalCORS = module.updateLocalCORS;
        installedListeners = global.chrome.runtime.onInstalled.addListener.mock.calls.map(([fn]) => fn);
        startupListeners = global.chrome.runtime.onStartup.addListener.mock.calls.map(([fn]) => fn);
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it('registers updateLocalCORS on install and startup', () => {
        expect(installedListeners).toContain(updateLocalCORS);
        expect(startupListeners).toContain(updateLocalCORS);
    });

    it('replaces both rules and limits each one to requests sent by the extension', async () => {
        await updateLocalCORS();

        const action = {
            type: 'modifyHeaders',
            requestHeaders: [
                { header: 'Origin', operation: 'remove' }
            ],
            responseHeaders: [
                { header: 'Access-Control-Allow-Origin', operation: 'set', value: '*' },
                { header: 'Access-Control-Allow-Methods', operation: 'set', value: 'GET, POST, PUT, DELETE, OPTIONS' },
                { header: 'Access-Control-Allow-Headers', operation: 'set', value: 'Content-Type, Authorization' }
            ]
        };
        expect(global.chrome.declarativeNetRequest.updateDynamicRules).toHaveBeenCalledTimes(1);
        expect(global.chrome.declarativeNetRequest.updateDynamicRules).toHaveBeenCalledWith({
            removeRuleIds: [1, 2],
            addRules: [
                { id: 1, priority: 1, action, condition: { urlFilter: '||localhost', initiatorDomains: ['mock-id'], resourceTypes: ['xmlhttprequest'] } },
                { id: 2, priority: 1, action, condition: { urlFilter: '||127.0.0.1', initiatorDomains: ['mock-id'], resourceTypes: ['xmlhttprequest'] } }
            ]
        });
    });

    it('logs a rule that the browser rejects and finishes normally', async () => {
        const rejection = new Error('invalid rule condition');
        global.chrome.declarativeNetRequest.updateDynamicRules.mockRejectedValueOnce(rejection);
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

        await expect(updateLocalCORS()).resolves.toBeUndefined();

        expect(logged).toHaveBeenCalledWith(expect.stringContaining('local model'), rejection);
        logged.mockRestore();
    });

    it('should not throw if declarativeNetRequest is undefined', () => {
        // Temporarily remove declarativeNetRequest
        const original = global.chrome.declarativeNetRequest;
        global.chrome.declarativeNetRequest = undefined;

        expect(() => updateLocalCORS()).not.toThrow();

        // Restore
        global.chrome.declarativeNetRequest = original;
    });
});

describe('Background Script - toolbar button', () => {
    async function loadBackground(extra) {
        vi.resetModules();
        const onClicked = { addListener: vi.fn() };
        global.chrome = {
            action: { onClicked },
            runtime: {
                onInstalled: { addListener: vi.fn() },
                onStartup: { addListener: vi.fn() },
                onMessage: { addListener: vi.fn() }
            },
            ...extra
        };
        await import('./index');
        return onClicked.addListener;
    }

    it('toggles the Firefox sidebar on click', async () => {
        const toggle = vi.fn().mockResolvedValue();
        const addListener = await loadBackground({ sidebarAction: { toggle } });

        expect(addListener).toHaveBeenCalledTimes(1);
        addListener.mock.calls[0][0]();
        expect(toggle).toHaveBeenCalledTimes(1);
    });

    it('adds no click listener when the browser has a side panel instead', async () => {
        const addListener = await loadBackground({ sidePanel: { setPanelBehavior: vi.fn().mockResolvedValue() } });

        expect(addListener).not.toHaveBeenCalled();
    });
});
