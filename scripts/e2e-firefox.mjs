// Drives the built Firefox extension (dist-firefox/) in a copy of a real Firefox, with a fresh profile and a local mock server.
// Usage: npm run build:firefox && node scripts/e2e-firefox.mjs
// FIREFOX_APP selects the application, /Applications/Firefox.app by default. macOS only.
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { copyFirefox, launchFirefox, waitFor } from '../e2e/support/marionette.mjs';

const dist = resolve(import.meta.dirname, '../dist-firefox');
const pdf = resolve(import.meta.dirname, '../e2e/fixtures/secret.pdf');
const ADDON_ID = 'tacit-sidebar@flecomet.github.io';
const WIDGET = ADDON_ID.replace(/[@.]/g, '_');
const UUID = '7d1f0e9a-3a51-4c53-9d0b-0a4c4f6e2b11';
const PANEL = `moz-extension://${UUID}/src/sidepanel/index.html`;
const MARKER = 'PLAINTEXT_MARKER_7f3a';
const SESSIONS = 300;
const PROMPT_BOX = 'textarea[placeholder^="Ask"]';

const results = [];
async function check(name, run) {
    try {
        const detail = await run();
        results.push(true);
        console.log(`PASS  ${name}${detail ? `  (${detail})` : ''}`);
    } catch (error) {
        results.push(false);
        console.log(`FAIL  ${name}  (${error.message})`);
    } finally {
        // An open sidebar keeps its state and would write it over the next check's.
        // A dialog left by a failed check would block every later one.
        await firefox.browser(() => { for (const w of Services.wm.getEnumerator(null)) if (w.location.href.endsWith('/commonDialog.xhtml')) w.close(); }).catch(() => {});
        await closeSidebar().catch(() => {});
    }
}
function equal(actual, expected, what) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// OpenAI-compatible stub for the local provider, which also serves the visited pages.
let articleText = 'The museum opens at NINE_O_CLOCK.';
const received = [];
let replies = 0;
const server = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
        received.push({ path: request.url, method: request.method, host: request.headers.host, origin: request.headers.origin, body });
        if (request.url === '/article') return response.setHeader('Content-Type', 'text/html').end(`<title>Mock Article</title><h1>Mock Article</h1><p>${articleText}</p>`);
        if (request.url === '/site') return response.setHeader('Content-Type', 'text/html').end('<title>Site</title>');
        response.setHeader('Content-Type', 'application/json');
        if (request.url.endsWith('/models/user')) return response.end(JSON.stringify({ data: [1, 2, 3, 4, 5].map(n => ({
            id: `mock/priced-${n}`, name: `Priced ${n}`, created: 1780000000, pricing: { prompt: `${n}e-6`, completion: `${n}e-6` },
            reasoning: { mandatory: false, supported_efforts: ['high', 'low', 'none'] },
        })) }));
        if (request.url.endsWith('/models')) return response.end(JSON.stringify({ data: [{ id: 'mock-model' }] }));
        if (request.url.endsWith('/chat/completions')) return response.end(JSON.stringify({ choices: [{ message: { content: `MOCK_LOCAL reply ${++replies}` } }] }));
        return response.writeHead(404).end('{}');
    });
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const { port } = server.address();
const chats = () => received.filter(r => r.method === 'POST' && r.path === '/v1/chat/completions');

const directory = await mkdtemp(join(tmpdir(), 'tacit-firefox-'));
const profile = join(directory, 'profile');
await mkdir(profile);
const binary = copyFirefox(process.env.FIREFOX_APP || '/Applications/Firefox.app', directory);
let firefox;

async function start() {
    firefox = await launchFirefox({
        binary, profile, prefs: {
            'extensions.webextensions.uuids': JSON.stringify({ [ADDON_ID]: UUID }),
            // A temporary add-on is removed when Firefox stops; its data must survive the restart.
            'extensions.webextensions.keepStorageOnUninstall': true,
            'extensions.webextensions.keepUuidOnUninstall': true,
            // Grants permission requests without the prompt, which belongs to the browser and not to the page.
            'extensions.webextOptionalPermissionPrompts': false,
            'network.dns.localDomains': 'example.test,protected.test',
            // Firefox closes addons.mozilla.org and similar sites to extensions through this list.
            'extensions.webextensions.restrictedDomains': 'protected.test',
            'dom.security.https_first': false,
            'app.update.disabledForTesting': true,
        },
    });
    await firefox.installAddon(dist);
    // Firefox opens the sidebar of a newly installed add-on.
    await sidebarOpen(true);
    await closeSidebar();
}

// ── The panel in a tab, where Marionette can type and click ──────
const panelShows = (text, timeout) => waitFor(`"${text}" in the panel`, () => firefox.page(text => document.body.innerText.includes(text), text), timeout);
async function openPanel(state) {
    if (state) {
        // Seeded from an extension page that does not run the panel, which could overwrite the value.
        await firefox.goto(`moz-extension://${UUID}/pdf.worker.min.js`);
        await firefox.page(value => chrome.storage.local.set({ 'tacit-storage': value }), JSON.stringify({ state, version: 5 }));
    }
    await firefox.goto(PANEL);
}
const localState = (host = `127.0.0.1:${port}`) => ({ providerMode: 'local', localBaseUrl: `http://${host}/v1`, model: 'mock-model' });
async function send(text) {
    const expected = `MOCK_LOCAL reply ${replies + 1}`;
    await firefox.type(PROMPT_BOX, text);
    await firefox.click('button[aria-label="Send"]:not([disabled])');
    await panelShows(expected);
}

// ── The panel in the real sidebar, beside the visited page ───────
const sidebarOpen = (open) => waitFor(`the sidebar to be ${open ? 'open' : 'closed'}`, () => firefox.browser((id, open) => (SidebarController.isOpen && SidebarController.currentID === id) === open, `${WIDGET}-sidebar-action`, open));
const closeSidebar = () => firefox.browser(() => SidebarController.hide());
async function openSidebar() {
    await firefox.browser(id => { SidebarController.show(id); }, `${WIDGET}-sidebar-action`);
    await waitFor('the panel in the sidebar', () => inSidebar(content => Boolean(content.document.querySelector('button[aria-label="Chat history"]:not([disabled])'))));
}
// The function runs as if the user had just clicked, which Firefox requires for permission requests.
const inSidebar = (fn, ...args) => firefox.browser((source, args) => new Promise((done, fail) => {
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
const sidebarShows = (text) => waitFor(`"${text}" in the sidebar`, () => inSidebar((content, text) => content.document.body.innerText.includes(text), text));
const clickInSidebar = (selector) => waitFor(selector, () => inSidebar((content, selector) => {
    const button = content.document.querySelector(`${selector}:not([disabled])`);
    button?.click();
    return Boolean(button);
}, selector));
const readPage = () => clickInSidebar('button[title="Import current page text"]');

// alert() and confirm() called from the sidebar open a separate window.
const answerDialog = (button) => waitFor('a dialog', () => firefox.browser(async (button) => {
    const dialog = [...Services.wm.getEnumerator(null)].find(w => w.location.href.endsWith('/commonDialog.xhtml') && w.document.readyState === 'complete');
    const text = dialog?.document.getElementById('infoBody')?.textContent;
    if (!text) return null;
    dialog.document.querySelector('dialog').getButton(button).click();
    return text;
}, button));

try {
    await start();
    console.log(`Firefox ${firefox.version}`);

    await check('the button and the shortcut open and close the sidebar', async () => {
        await firefox.goto(`http://example.test:${port}/article`);
        const button = `#${WIDGET}-BAP`;
        await firefox.clickBrowser(button);
        await sidebarOpen(true);
        await waitFor('the panel in the sidebar', () => inSidebar(content => Boolean(content.document.querySelector('button[aria-label="Send"]'))));
        // The ESR still has the former sidebar, which opens at 216 px; an extension cannot set its width.
        const { width, visible } = await inSidebar(content => ({
            width: content.innerWidth,
            visible: ['button[aria-label="Chat history"]', 'button[aria-label="Settings"]', 'textarea', 'button[aria-label="Send"]'].filter(selector => {
                const box = content.document.querySelector(selector)?.getBoundingClientRect();
                return box?.width > 0 && box.left >= 0 && box.right <= content.innerWidth;
            }).length,
        }));
        const minimum = await firefox.browser(() => Services.prefs.getBoolPref('sidebar.revamp', false)) ? 320 : 200;
        if (width < minimum) throw new Error(`the sidebar is ${width} px wide`);
        equal(visible, 4, 'main controls inside the sidebar');
        await firefox.clickBrowser(button);
        await sidebarOpen(false);
        const pressShortcut = () => firefox.browser(id => document.getElementById(id).doCommand(), `ext-key-id-${WIDGET}-sidebar-action`);
        await pressShortcut();
        await sidebarOpen(true);
        await pressShortcut();
        await sidebarOpen(false);
        return `${Math.round(width)} px`;
    });

    await check('local models receive no Origin and a site keeps its own', async () => {
        for (const host of [`localhost:${port}`, `127.0.0.1:${port}`]) {
            await openPanel(localState(host));
            await send('ping');
            equal(chats().filter(r => r.host === host).map(r => r.origin ?? 'none'), ['none'], `Origin sent to ${host}`);
        }
        for (const [from, to] of [['127.0.0.1', 'localhost'], ['localhost', '127.0.0.1']]) {
            await firefox.goto(`http://${from}:${port}/site`);
            await firefox.page(url => fetch(url, { method: 'POST', body: 'x' }).then(() => {}, () => {}), `http://${to}:${port}/from-site`);
            equal(received.findLast(r => r.path === '/from-site' && r.host === `${to}:${port}`)?.origin, `http://${from}:${port}`, `Origin sent by a site to ${to}`);
        }
    });

    await check('the price slider filters while the list stays open, and a reasoning level is sent', async () => {
        await openPanel({ providerMode: 'cloud', activeCloudProvider: 'openrouter', favorites: ['mock/priced-1'] });
        await firefox.click('button[aria-label="Settings"]');
        await firefox.type('input[aria-label="Key label"]', 'mock');
        await firefox.type('input[aria-label="API key"]', 'sk-mock');
        await firefox.type('input[aria-label="Endpoint"]', `http://127.0.0.1:${port}/v1`);
        await firefox.click('//button[normalize-space()="Save key"]');
        await panelShows('mock');
        await firefox.click('button[aria-label="Close Settings"]');
        await firefox.click('input[placeholder="Search model..."]');
        await firefox.click('//button[starts-with(normalize-space(), "Price")]');
        const listed = () => firefox.page(() => [...document.querySelectorAll('[data-model-id]')].map(e => e.dataset.modelId.at(-1)).join(''));
        equal(await listed(), '12345', 'models before the drag');
        const thumb = await firefox.page(() => {
            const { left, right, top, height } = document.querySelector('input[aria-label^="Maximum input price"]').getBoundingClientRect();
            return { from: Math.round(right - 7), to: Math.round((left + right) / 2), y: Math.round(top + height / 2) };
        });
        await firefox.send('WebDriver:PerformActions', { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [
            { type: 'pointerMove', x: thumb.from, y: thumb.y, duration: 0 }, { type: 'pointerDown', button: 0 },
            { type: 'pointerMove', x: thumb.to, y: thumb.y, duration: 200 }, { type: 'pointerUp', button: 0 },
        ] }] });
        await new Promise(done => setTimeout(done, 400)); // The picker closes 200 ms after it loses the focus.
        equal(await listed(), '123', 'models after the drag');
        await firefox.click('[data-model-id="mock/priced-2"]');
        await firefox.page(() => {
            const select = document.querySelector('select[aria-label="Reasoning level"]');
            Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'low');
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await firefox.type(PROMPT_BOX, 'ping');
        await firefox.click('button[aria-label="Send"]:not([disabled])');
        await waitFor('the request', () => chats().some(r => JSON.parse(r.body).model === 'mock/priced-2'));
        equal(JSON.parse(chats().at(-1).body).reasoning, { effort: 'low' }, 'reasoning field');
    });

    await check('Cmd+Shift+O opens an empty chat in the panel, and the bookmarks elsewhere', async () => {
        // Sent to the browser window like a physical key, so that Firefox can apply its own shortcut.
        const press = () => firefox.browser(() => {
            const tip = Cc['@mozilla.org/text-input-processor;1'].createInstance(Ci.nsITextInputProcessor);
            window.focus();
            gBrowser.selectedBrowser.focus();
            if (!tip.beginInputTransactionForTests(window)) throw new Error('no input transaction');
            const meta = new KeyboardEvent('', { key: 'Meta', code: 'MetaLeft' });
            const shift = new KeyboardEvent('', { key: 'Shift', code: 'ShiftLeft' });
            const letter = new KeyboardEvent('', { key: 'o', code: 'KeyO', keyCode: KeyboardEvent.DOM_VK_O });
            for (const key of [meta, shift, letter]) tip.keydown(key);
            for (const key of [letter, shift, meta]) tip.keyup(key);
        });
        const library = () => firefox.browser(() => [...Services.wm.getEnumerator(null)].filter(w => w.location.href.endsWith('/places.xhtml')).map(w => w.close()).length > 0);
        await firefox.goto(`http://example.test:${port}/article`);
        await press();
        await waitFor('the bookmarks window over a site', library);
        await openPanel(localState());
        await send('ping');
        await press();
        const userMessages = () => firefox.page(() => document.querySelectorAll('[data-message-role=user]').length);
        await waitFor('an empty chat', async () => await userMessages() === 0);
        await new Promise(done => setTimeout(done, 1000)); // The window opened within this time over the site.
        equal(await library(), false, 'bookmarks window over the panel');
    });

    await check('the visited page is read, also after its access was revoked', async () => {
        await openPanel(localState());
        await firefox.goto(`http://example.test:${port}/article`);
        await openSidebar();
        const readAndSend = async (expectedText) => {
            const expected = `MOCK_LOCAL reply ${replies + 1}`;
            await readPage();
            await inSidebar((content, selector) => {
                const box = content.document.querySelector(selector);
                box.value = 'When does it open?';
                box.dispatchEvent(new content.Event('input', { bubbles: true }));
            }, PROMPT_BOX);
            await clickInSidebar('button[aria-label="Send"]');
            await sidebarShows(expected);
            if (!chats().at(-1).body.includes(expectedText)) throw new Error(`the page text ${expectedText} did not reach the server`);
        };
        await readAndSend('NINE_O_CLOCK');

        const hasAccess = () => firefox.browser((id, url) => WebExtensionPolicy.getByID(id).canAccessURI(Services.io.newURI(url)), ADDON_ID, 'https://unlisted.example/');
        await firefox.browser(async (id) => {
            const { ExtensionPermissions } = ChromeUtils.importESModule('resource://gre/modules/ExtensionPermissions.sys.mjs');
            await ExtensionPermissions.remove(id, { permissions: [], origins: ['<all_urls>'] }, WebExtensionPolicy.getByID(id).extension);
        }, ADDON_ID);
        equal(await hasAccess(), false, 'site access after it was revoked');
        // New text, because the first message keeps showing the old one.
        articleText = 'The museum now opens at TEN_O_CLOCK.';
        await firefox.goto(`http://example.test:${port}/article`);
        await readAndSend('TEN_O_CLOCK');
        equal(await hasAccess(), true, 'site access after the click');
    });

    await check('a built-in page and a protected site are refused with an explanation', async () => {
        for (const url of ['about:addons', `http://protected.test:${port}/article`]) {
            await firefox.goto(url);
            await openSidebar();
            await readPage();
            const text = await answerDialog('accept');
            if (!text.startsWith('Cannot read this page')) throw new Error(`${url}: ${text}`);
            await closeSidebar();
        }
    });

    await check('the text of an attached PDF reaches the server', async () => {
        await openPanel(localState());
        await firefox.type('input[type=file]', pdf);
        await panelShows('secret.pdf');
        await send('Read the file');
        if (!chats().at(-1).body.includes('ZEBRA42')) throw new Error('the PDF text did not reach the server');
    });

    await check('a conversation is deleted only after confirmation', async () => {
        const session = (id, title) => ({ id, title, model: 'mock-model', updatedAt: 1000, messages: [{ role: 'user', content: title }] });
        await openPanel({ ...localState(), sessions: [session('a', 'Chat to delete'), session('b', 'Chat to keep')], currentSessionId: 'b', messages: [{ role: 'user', content: 'Chat to keep' }] });
        await firefox.goto(`http://example.test:${port}/article`);
        await openSidebar();
        await clickInSidebar('button[aria-label="Chat history"]');
        await sidebarShows('Chat to delete');
        const listed = () => inSidebar(content => [...content.document.querySelectorAll('.group span.font-medium')].map(e => e.textContent.trim()).sort());
        // Deferred, because confirm() blocks the page and with it the answer of this call.
        const askDeletion = () => inSidebar(content => {
            const row = [...content.document.querySelectorAll('.group')].find(e => e.textContent.includes('Chat to delete'));
            content.setTimeout(() => row.querySelector('button').click(), 0);
        });
        await askDeletion();
        equal(await answerDialog('cancel'), 'Delete this chat?', 'dialog text');
        equal(await listed(), ['Chat to delete', 'Chat to keep'], 'conversations after a refusal');
        await askDeletion();
        await answerDialog('accept');
        await waitFor('the deletion', async () => (await listed()).join() === 'Chat to keep');
    });

    await check(`${SESSIONS} conversations are encrypted and survive a stopped background page and a restart`, async () => {
        const sessions = Array.from({ length: SESSIONS }, (_, s) => ({
            id: `s${s}`, title: `${MARKER} chat ${s}`, model: 'mock-model', updatedAt: 1000 + s,
            messages: Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${MARKER} message ${s}-${i} ${'lorem ipsum '.repeat(170)}` })),
        }));
        await openPanel({ ...localState(), sessions, currentSessionId: 's0', messages: sessions[0].messages });
        await panelShows(`${MARKER} message 0-11`);
        const started = Date.now();
        await firefox.click('button[aria-label="Settings"]');
        await firefox.click('//button[normalize-space()="Enable history encryption"]');
        await firefox.click('button[aria-label="Close Settings"]');
        const shield = () => firefox.page(() => Boolean(document.querySelector('button[aria-label="Current history encrypted"]')));
        await waitFor('the encryption shield', shield, 180000);
        const seconds = (Date.now() - started) / 1000;
        const blob = await firefox.page(() => chrome.storage.local.get('tacit-storage').then(stored => stored['tacit-storage']));
        if (blob.includes(MARKER)) throw new Error('the settings still hold readable conversations');

        await firefox.browser(id => WebExtensionPolicy.getByID(id).extension.terminateBackground(), ADDON_ID);
        equal(await firefox.browser(id => WebExtensionPolicy.getByID(id).extension.backgroundState, ADDON_ID), 'stopped', 'background state');
        await send('sent after the background stopped');
        await waitFor('the message to be stored', async () => {
            await firefox.goto(PANEL);
            await panelShows('sent after the background stopped', 5000);
            return true;
        }, 30000);

        await firefox.quit();
        await start();
        await openPanel();
        await panelShows('sent after the background stopped');
        await waitFor('the encryption shield after a restart', shield);
        await firefox.click('button[aria-label="Chat history"]:not([disabled])');
        const listed = await waitFor('the history list', () => firefox.page(marker => [...document.querySelectorAll('.group span.font-medium')].filter(e => e.textContent.includes(`${marker} chat`)).length, MARKER));
        equal(listed, SESSIONS, 'conversations listed after a restart');
        return `encrypted in ${seconds.toFixed(0)} s`;
    });
} catch (error) {
    results.push(false);
    console.log(`FAIL  script completed  (${error.stack})`);
} finally {
    await firefox?.quit();
    server.closeAllConnections();
    server.close();
    await rm(directory, { recursive: true, force: true });
}
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
