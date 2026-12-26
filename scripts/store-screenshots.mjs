// Makes the 1280 x 800 store images of the built extension, from recorded conversations and without any paid request.
// Usage: npm run screenshots:store. Exits with code 2 when an image was replaced, so that a release stops until it is committed.
// --record asks OpenRouter the two questions again, with VITE_OPENROUTER_IMAGE_API_KEY from .env (about 4 cents).
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { parseEnv } from 'node:util';
import { panelUi } from '../e2e/support/extension.mjs';
import { EXTENSION_URL, PANEL, UUID_PREF, sidebarOf } from '../e2e/support/firefoxPanel.mjs';
import { copyFirefox, launchFirefox, waitFor } from '../e2e/support/marionette.mjs';
import { changedPixels } from './screenshot-diff.mjs';

const root = resolve(import.meta.dirname, '..');
const fixtures = join(root, 'e2e/fixtures/store');
const SIZE = { width: 1280, height: 800 };
const PANEL_WIDTH = 420;
// Repeated captures of one build gave no different pixel; a changed icon gives dozens.
const NOISE_PIXELS = 20;
const SITE = 'http://harbourmuseum.example/';
const IMAGE_SLOT = '{{generated image}}';
const RECORDINGS = [
    { name: 'page-question', model: 'anthropic/claude-sonnet-5.5', prompt: 'We arrive Saturday at 3 pm with two children, 7 and 9. What can we still do, and what does it cost? Keep it short.' },
    { name: 'generated-image', model: 'google/gemini-3.1-flash-lite-image', prompt: 'Turn this page into a colourful infographic.' },
];
const FAVORITES = ['anthropic/claude-sonnet-5.5', 'openai/gpt-6.1-sol', 'google/gemini-3.8-flash', 'google/gemini-3.1-flash-lite-image'];
const record = process.argv.includes('--record');

const catalogue = await readFile(join(root, 'src/services/__fixtures__/openrouter-models.json'));
const modelName = (id) => JSON.parse(catalogue).data.find(model => model.id === id).name;
const demoPage = await readFile(join(fixtures, 'page.html'));

// ── Local server: the visited page, the model list and, when recording, a relay to OpenRouter ──
let openRouterKey;
const server = createServer(async (request, response) => {
    // Firefox reaches the demo site through this server as a proxy, and then sends the full address.
    const { pathname } = new URL(request.url, SITE);
    if (request.headers.host === new URL(SITE).host) return response.setHeader('Content-Type', 'text/html').end(pathname === '/' ? demoPage : '');
    if (pathname.startsWith('/v1/models')) return response.setHeader('Content-Type', 'application/json').end(catalogue);
    if (!openRouterKey || pathname !== '/v1/chat/completions') return response.writeHead(404).end('{}');
    // The key is added here, so the browser profile and the recording never hold it.
    const answer = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openRouterKey}` },
        body: Buffer.concat(await request.toArray()),
    });
    response.writeHead(answer.status, { 'Content-Type': answer.headers.get('content-type') });
    Readable.fromWeb(answer.body).pipe(response);
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const { port } = server.address();
const endpoint = `http://127.0.0.1:${port}/v1`;

// Runs in an extension page that does not run the panel, which could overwrite the value.
const mergeState = async (changes) => {
    const { 'tacit-storage': saved } = await chrome.storage.local.get('tacit-storage');
    const { state, version } = JSON.parse(saved);
    await chrome.storage.local.set({ 'tacit-storage': JSON.stringify({ state: { ...state, ...changes }, version }) });
};
const conversation = (model, messages) => ({
    model, favorites: FAVORITES, messages, currentSessionId: 'demo',
    sessions: [{ id: 'demo', title: 'Harbour Museum', model, updatedAt: 1000, messages }],
});
// Runs in the panel; the messages scroll to the end when they appear, and the images should show the question.
const settle = (document) => {
    const [first] = document.querySelectorAll('[data-message-role]');
    let list = first?.parentElement;
    while (list && list.scrollHeight <= list.clientHeight) list = list.parentElement;
    list?.scrollTo({ top: 0, behavior: 'instant' });
    return (!list || list.scrollTop === 0) && [...document.images].every(image => image.complete)
        && document.getAnimations().every(animation => animation.playState !== 'running');
};
const pause = (ms) => new Promise(done => setTimeout(done, ms));

// ── Chrome ──────────────────────────────────────────────────────
async function withChrome(run) {
    const dist = join(root, 'dist');
    const profile = await mkdtemp(join(tmpdir(), 'tacit-store-'));
    const context = await chromium.launchPersistentContext(profile, {
        channel: 'chromium',
        args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, `--host-resolver-rules=MAP ${new URL(SITE).host} 127.0.0.1:${port}`],
    });
    try {
        const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
        const origin = new URL(worker.url()).origin === 'null' ? `chrome-extension://${new URL(worker.url()).host}` : new URL(worker.url()).origin;
        const panel = await context.newPage();
        await panel.setViewportSize({ width: PANEL_WIDTH, height: SIZE.height });
        await panel.goto(`${origin}/src/sidepanel/index.html`);
        await panel.getByLabel('Settings').click();
        await panel.getByRole('button', { name: 'OpenRouter', exact: true }).click();
        await panel.getByLabel('Key label').fill('demo');
        await panel.getByLabel('API key').fill('demo');
        await panel.getByLabel('Endpoint').fill(endpoint);
        await panel.getByRole('button', { name: 'Save key' }).click();
        await panel.getByRole('button', { name: 'Use key demo' }).waitFor();
        await panel.getByLabel('Close Settings').click();
        const site = await context.newPage();
        await site.setViewportSize({ width: SIZE.width - PANEL_WIDTH, height: SIZE.height });
        await site.goto(SITE);
        return await run({ context, panel, site, origin });
    } finally {
        await context.close();
        await rm(profile, { recursive: true, force: true });
    }
}

async function captureChrome({ context, panel, site, origin }, scene) {
    await panel.goto(`${origin}/pdf.worker.min.js`);
    await panel.evaluate(mergeState, scene.state);
    await panel.goto(`${origin}/src/sidepanel/index.html`);
    await panel.getByText(scene.shows).first().waitFor();
    if (scene.picker) {
        await panel.getByRole('combobox', { name: 'Search model...' }).click();
        await panel.getByRole('button', { name: /^Price/ }).click();
        await panel.mouse.move(0, 0);
    }
    await pause(1000);
    await waitFor('the panel to settle', () => panel.evaluate(`(${settle})(document)`));
    const images = [await site.screenshot(), await panel.screenshot({ animations: 'disabled' })];
    // The tests open the panel in a tab, so the two pages are placed side by side here.
    const sheet = await context.newPage();
    await sheet.setViewportSize(SIZE);
    await sheet.setContent(`<body style="margin:0;display:flex">${images.map(image => `<img src="data:image/png;base64,${image.toString('base64')}">`).join('')}`);
    await sheet.waitForFunction(() => [...document.images].every(image => image.complete));
    const image = await sheet.screenshot();
    await sheet.close();
    return { image, areas: [{ x: 0, y: 0, ...SIZE }] };
}

// ── Firefox ─────────────────────────────────────────────────────
async function withFirefox(run) {
    const directory = await mkdtemp(join(tmpdir(), 'tacit-store-'));
    const profile = join(directory, 'profile');
    await mkdir(profile);
    Object.assign(process.env, { MOZ_HEADLESS_WIDTH: String(SIZE.width), MOZ_HEADLESS_HEIGHT: String(SIZE.height) });
    let firefox;
    try {
        firefox = await launchFirefox({
            binary: copyFirefox(process.env.FIREFOX_APP || '/Applications/Firefox.app', directory), profile, prefs: {
                ...UUID_PREF,
                'app.update.disabledForTesting': true,
                'dom.security.https_first': false,
                'network.proxy.type': 1,
                'network.proxy.http': '127.0.0.1',
                'network.proxy.http_port': port,
                'layout.css.devPixelsPerPx': '1.0',
                'ui.systemUsesDarkTheme': 0,
            },
        });
        await firefox.installAddon(join(root, 'dist-firefox'));
        const sidebar = sidebarOf(() => firefox);
        // Firefox opens the sidebar of a newly installed add-on.
        await sidebar.sidebarOpen(true);
        await sidebar.closeSidebar();
        await firefox.goto(PANEL);
        await firefox.click('button[aria-label="Settings"]');
        await firefox.type('input[aria-label="Key label"]', 'demo');
        await firefox.type('input[aria-label="API key"]', 'demo');
        await firefox.type('input[aria-label="Endpoint"]', endpoint);
        await firefox.click('//button[normalize-space()="Save key"]');
        await waitFor('the saved key', () => firefox.page(() => Boolean(document.querySelector('button[aria-label="Use key demo"]'))));
        return await run({ firefox, sidebar });
    } finally {
        await firefox?.quit();
        await rm(directory, { recursive: true, force: true });
    }
}

async function captureFirefox({ firefox, sidebar }, scene) {
    await firefox.goto(`${EXTENSION_URL}/pdf.worker.min.js`);
    await firefox.page(mergeState, scene.state);
    await firefox.goto(SITE);
    await sidebar.openSidebar();
    await firefox.browser((width) => {
        document.getElementById('sidebar-box').style.width = `${width}px`;
        // Marionette marks the window as remotely controlled, with a striped address bar.
        document.documentElement.removeAttribute('remotecontrol');
        // The demo site has no certificate, which says nothing about the extension.
        for (const id of ['trust-icon-container', 'identity-box']) document.getElementById(id)?.style.setProperty('display', 'none');
    }, PANEL_WIDTH);
    await waitFor(scene.shows, () => sidebar.inSidebar((content, text) => content.document.body.innerText.includes(text) || [...content.document.querySelectorAll('input')].some(input => input.value === text), scene.shows));
    if (scene.picker) {
        await waitFor('the model list', () => sidebar.inSidebar(content => {
            const { document } = content;
            if (!document.querySelector('[role=combobox][aria-expanded=true]')) document.querySelector('[role=combobox] + button').click();
            const price = [...document.querySelectorAll('button')].find(button => button.textContent.startsWith('Price'));
            price?.click();
            return Boolean(price);
        }));
    }
    await pause(1000);
    await waitFor('the panel to settle', () => sidebar.inSidebar(`content => (${settle})(content.document)`));
    await firefox.send('Marionette:SetContext', { value: 'chrome' });
    const { value } = await firefox.send('WebDriver:TakeScreenshot', { full: false });
    await firefox.send('Marionette:SetContext', { value: 'content' });
    // The toolbar changes with each Firefox version, so only the page and the panel are compared.
    const areas = await firefox.browser(() => [gBrowser.selectedBrowser, document.getElementById('sidebar').contentDocument.getElementById('webext-panels-browser')].map((element, index) => {
        const outer = index ? document.getElementById('sidebar').getBoundingClientRect() : { x: 0, y: 0 };
        const box = element.getBoundingClientRect();
        const [x, y] = [Math.ceil(outer.x + box.x), Math.ceil(outer.y + box.y)];
        return { x, y, width: Math.min(Math.floor(outer.x + box.right), innerWidth) - x, height: Math.min(Math.floor(outer.y + box.bottom), innerHeight) - y };
    }));
    await sidebar.closeSidebar();
    return { image: Buffer.from(value, 'base64'), areas };
}

// ── Recording ───────────────────────────────────────────────────
async function recordConversations({ context, panel, site }) {
    openRouterKey = parseEnv(await readFile(join(root, '.env'), 'utf8')).VITE_OPENROUTER_IMAGE_API_KEY;
    if (!openRouterKey) throw new Error('VITE_OPENROUTER_IMAGE_API_KEY is missing from .env');
    const ui = panelUi(panel);
    for (const { name, model, prompt } of RECORDINGS) {
        await ui.newChat();
        await ui.pickModel(modelName(model), modelName(model));
        await site.bringToFront();
        await panel.getByTitle('Import current page text').click();
        await panel.getByText(/^Page Context/).waitFor();
        await ui.send(prompt);
        await ui.reply(0).getByText('cost:', { exact: true }).waitFor({ timeout: 180000 });
        const messages = await panel.evaluate(async () => JSON.parse((await chrome.storage.local.get('tacit-storage'))['tacit-storage']).state.messages);
        let text = JSON.stringify({ model, messages }, null, 2) + '\n';
        const [, type, data] = text.match(/data:image\/(\w+);base64,([A-Za-z0-9+/=]+)/) || [];
        if (data) {
            // The reply holds the image twice, in its text and as an attachment.
            await writeFile(join(fixtures, `${name}.${type}`), Buffer.from(data, 'base64'));
            text = text.replaceAll(data, IMAGE_SLOT);
        }
        await writeFile(join(fixtures, `${name}.json`), text);
        console.log(`Recorded ${name}: ${messages.at(-1).metadata.cost} USD`);
    }
    openRouterKey = undefined;
}

async function loadScenes() {
    const scenes = [];
    for (const { name, prompt } of RECORDINGS) {
        let text = await readFile(join(fixtures, `${name}.json`), 'utf8');
        const [, type] = text.match(/data:image\/(\w+);/) || [];
        if (type) text = text.replaceAll(IMAGE_SLOT, await readFile(join(fixtures, `${name}.${type}`), 'base64'));
        const { model, messages } = JSON.parse(text);
        scenes.push({ name, state: conversation(model, messages), shows: prompt });
    }
    return [...scenes, { name: 'model-picker', state: conversation(FAVORITES[1], []), shows: 'No messages yet', picker: true }];
}

// ── Comparison with the committed images ────────────────────────
async function countChanges(context, path, { image, areas }) {
    if (!existsSync(path)) return Infinity;
    const page = await context.newPage();
    try {
        return await page.evaluate(async ({ sources, areas, compare }) => {
            const [before, after] = await Promise.all(sources.map(async (source) => {
                const picture = new Image();
                picture.src = `data:image/png;base64,${source}`;
                await picture.decode();
                const canvas = new OffscreenCanvas(picture.width, picture.height).getContext('2d');
                canvas.drawImage(picture, 0, 0);
                return canvas.getImageData(0, 0, picture.width, picture.height);
            }));
            if (before.width !== after.width || before.height !== after.height) return Number.MAX_SAFE_INTEGER;
            return (0, eval)(`(${compare})`)(before.data, after.data, after.width, areas);
        }, { sources: [(await readFile(path)).toString('base64'), image.toString('base64')], areas, compare: String(changedPixels) });
    } finally {
        await page.close();
    }
}

let replaced = 0;
try {
    await withChrome(async (chrome) => {
        if (record) await recordConversations(chrome);
        const scenes = await loadScenes();
        const save = async (browser, index, capture) => {
            const path = join(root, 'assets/store', browser, `${index + 1}-${scenes[index].name}.png`);
            const changes = await countChanges(chrome.context, path, capture);
            const isNew = changes > NOISE_PIXELS;
            if (isNew) {
                await mkdir(dirname(path), { recursive: true });
                await writeFile(path, capture.image);
                replaced++;
            }
            console.log(`${isNew ? 'REPLACED ' : 'unchanged'}  ${relative(root, path)}${changes === Infinity ? '' : `  (${changes} pixels differ)`}`);
        };
        for (const [index, scene] of scenes.entries()) await save('chrome', index, await captureChrome(chrome, scene));
        await withFirefox(async (firefox) => {
            for (const [index, scene] of scenes.entries()) await save('firefox', index, await captureFirefox(firefox, scene));
        });
    });
} finally {
    server.closeAllConnections();
    server.close();
}
console.log(replaced ? `${replaced} store images were replaced. Look at them and commit assets/store.` : 'The store images are up to date.');
process.exit(replaced ? 2 : 0);
