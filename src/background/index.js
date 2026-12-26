// Background Service Worker
import { createHistoryService } from './historyService';

// Validates side panel opening on action click (Chrome 116+)
if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel
        .setPanelBehavior({ openPanelOnActionClick: true })
        .catch((error) => console.error(error));
}

// Firefox has no side panel; its sidebar only opens from a user action such as this click.
if (chrome.sidebarAction) {
    chrome.action.onClicked.addListener(() => {
        chrome.sidebarAction.toggle().catch((error) => console.error(error));
    });
}

// Owns every history write and the resumable encryption migration.
createHistoryService().register();

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

// Local servers such as Ollama refuse requests that carry the extension's Origin.
export async function updateLocalCORS() {
    if (!chrome.declarativeNetRequest) return;
    // Without this limit, any visited site could reach the local server through the same rule.
    const extensionHost = new URL(chrome.runtime.getURL('')).host;
    const addRules = LOCAL_HOSTS.map((host, index) => ({
        id: index + 1,
        priority: 1,
        action: {
            type: 'modifyHeaders',
            requestHeaders: [
                { header: 'Origin', operation: 'remove' }
            ],
            responseHeaders: [
                { header: 'Access-Control-Allow-Origin', operation: 'set', value: '*' },
                { header: 'Access-Control-Allow-Methods', operation: 'set', value: 'GET, POST, PUT, DELETE, OPTIONS' },
                { header: 'Access-Control-Allow-Headers', operation: 'set', value: 'Content-Type, Authorization' }
            ]
        },
        condition: {
            urlFilter: `||${host}`,
            initiatorDomains: [extensionHost],
            resourceTypes: ['xmlhttprequest']
        }
    }));
    try {
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: addRules.map(rule => rule.id), addRules });
    } catch (error) {
        console.error('Could not register the local model rules:', error);
    }
}

// Apply rules on installation and startup
chrome.runtime.onInstalled.addListener(updateLocalCORS);
chrome.runtime.onStartup.addListener(updateLocalCORS);
