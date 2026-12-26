// The built extension (dist-firefox/) in Firefox: its fixed identity and its real sidebar.
import { waitFor } from './marionette.mjs';

export const ADDON_ID = 'tacit-sidebar@flecomet.github.io';
export const WIDGET = ADDON_ID.replace(/[@.]/g, '_');
const UUID = '7d1f0e9a-3a51-4c53-9d0b-0a4c4f6e2b11';
export const EXTENSION_URL = `moz-extension://${UUID}`;
export const PANEL = `${EXTENSION_URL}/src/sidepanel/index.html`;
/** Gives the extension a known address in a fresh profile. */
export const UUID_PREF = { 'extensions.webextensions.uuids': JSON.stringify({ [ADDON_ID]: UUID }) };

/** Takes a function that returns the running Firefox, because a test can restart it. */
export function sidebarOf(firefox) {
    const sidebarOpen = (open) => waitFor(`the sidebar to be ${open ? 'open' : 'closed'}`, () => firefox().browser((id, open) => (SidebarController.isOpen && SidebarController.currentID === id) === open, `${WIDGET}-sidebar-action`, open));
    const closeSidebar = () => firefox().browser(() => SidebarController.hide());
    async function openSidebar() {
        await firefox().browser(id => { SidebarController.show(id); }, `${WIDGET}-sidebar-action`);
        await waitFor('the panel in the sidebar', () => inSidebar(content => Boolean(content.document.querySelector('button[aria-label="Chat history"]:not([disabled])'))));
    }
    // The function runs as if the user had just clicked, which Firefox requires for permission requests.
    const inSidebar = (fn, ...args) => firefox().browser((source, args) => new Promise((done, fail) => {
        const panel = document.getElementById('sidebar').contentDocument.getElementById('webext-panels-browser');
        const name = `tacit-e2e:${Math.random()}`;
        panel.messageManager.addMessageListener(name, function listener({ data }) {
            panel.messageManager.removeMessageListener(name, listener);
            if (data.error) fail(new Error(data.error));
            else done(data.value);
        });
        panel.messageManager.loadFrameScript(`data:,${encodeURIComponent(`{
            const input = content.windowUtils.setHandlingUserInput(true);
            let reply;
            try { reply = { value: (${source})(content, ...${JSON.stringify(args)}) }; } catch (error) { reply = { error: String(error) }; }
            input.destruct();
            sendAsyncMessage(${JSON.stringify(name)}, reply);
        }`)}`, false);
    }), String(fn), args);
    const clickInSidebar = (selector) => waitFor(selector, () => inSidebar((content, selector) => {
        const button = content.document.querySelector(`${selector}:not([disabled])`);
        button?.click();
        return Boolean(button);
    }, selector));
    return { sidebarOpen, closeSidebar, openSidebar, inSidebar, clickInSidebar };
}
