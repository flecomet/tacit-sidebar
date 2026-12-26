// Same checks as offline.spec.mjs against the real providers. Opt-in: TACIT_LIVE=1 npm run test:e2e:live.
// Keys come from .env; each call costs a fraction of a cent. Model names can be overridden when a catalogue changes.
import { readFileSync, existsSync } from 'node:fs';
import { test, expect } from './support/extension.mjs';

const envFile = new URL('../.env', import.meta.url);
const env = { ...(existsSync(envFile) ? Object.fromEntries(readFileSync(envFile, 'utf8').split('\n').filter(l => l.includes('=')).map(l => {
    const i = l.indexOf('=');
    return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')];
})) : {}), ...process.env };
const fixture = (name) => new URL(`./fixtures/${name}`, import.meta.url).pathname;
const model = (name, fallback) => env[`TACIT_LIVE_${name}_MODEL`] || fallback;

test.skip(env.TACIT_LIVE !== '1', 'set TACIT_LIVE=1 to call real providers');

test.describe('OpenRouter EU key', () => {
    test.skip(!env.VITE_OPENROUTER_API_KEY, 'VITE_OPENROUTER_API_KEY missing');
    test.beforeEach(async ({ extension: { ui } }) => {
        await ui.addKey('OpenRouter', env.VITE_OPENROUTER_API_KEY, { label: 'EU', eu: true });
        const name = model('OPENROUTER', 'OpenAI: GPT-5 Nano');
        await ui.pickModel(name.split(': ').pop(), name);
    });

    test('answers text, reads an image, a PDF and Markdown', async ({ extension: { page, ui, errors } }) => {
        await ui.send('Reply with exactly the word PONG and nothing else.');
        await expect(ui.reply(0)).toContainText('PONG', { timeout: 90000 });
        await expect(page.getByTestId('chat-cost')).toBeVisible();
        await ui.attach(fixture('logo.png'));
        await ui.send('Describe this image in at most ten words.');
        await expect(ui.reply(1)).toContainText(/\w+/, { timeout: 90000 });
        await ui.attach(fixture('secret.pdf'));
        await ui.attach(fixture('notes.md'));
        await ui.send('What is the secret word in the PDF and the codename in the notes? Answer as WORD / CODENAME.');
        await expect(ui.reply(2)).toContainText(/ZEBRA42[\s\S]*HERON-7/, { timeout: 90000 });
        expect(errors).toEqual([]);
    });

    test('web search request returns an answer', async ({ extension: { page, ui } }) => {
        await page.getByRole('button', { name: 'Enable Web Search' }).click();
        await ui.send('What is the title of the page at example.com? Answer in five words.');
        await expect(ui.reply(0)).toContainText(/Example Domain/i, { timeout: 90000 });
    });
});

test.describe('OpenRouter image generation', () => {
    // The EU region lists no image-output model, so this needs a key for the global endpoint.
    test.skip(!env.VITE_OPENROUTER_IMAGE_API_KEY, 'VITE_OPENROUTER_IMAGE_API_KEY (global endpoint key) missing');
    test('renders a generated image', async ({ extension: { page, ui } }) => {
        const sent = [];
        page.on('request', r => { if (r.method() === 'POST' && /chat\/completions/.test(r.url())) sent.push(r.postDataJSON()); });
        await ui.addKey('OpenRouter', env.VITE_OPENROUTER_IMAGE_API_KEY, { label: 'global' });
        const name = model('IMAGE', 'Google: Nano Banana 2 Lite (Gemini 3.1 Flash Lite Image)');
        await ui.pickModel(name, name);
        await ui.send('Generate a small image of a plain red circle on a white background.');
        await expect(ui.reply(0).locator('img')).toHaveCount(1, { timeout: 120000 });
        expect(sent[0].modalities).toEqual(['image', 'text']);
        await ui.send('Make the circle blue.');
        await expect(ui.reply(1).locator('img')).toHaveCount(1, { timeout: 120000 });
        expect(sent[1].messages[2].content.map(part => part.type)).toEqual(['text', 'image_url']);
        test.info().annotations.push({ type: 'cost', description: await page.getByTestId('chat-cost').textContent() });
        console.log('OpenRouter, two images:', await page.getByTestId('chat-cost').textContent());
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/openrouter-image.png` });
    });
});

const direct = [
    { provider: 'openai', key: 'VITE_OPENAI_API_KEY', search: 'luna', name: model('OPENAI', 'gpt-6-luna') },
    { provider: 'anthropic', key: 'VITE_ANTHROPIC_API_KEY', search: 'haiku', name: model('ANTHROPIC', 'Claude Haiku 5.5') },
    { provider: 'google', key: 'VITE_GOOGLE_API_KEY', search: 'flash', name: model('GOOGLE', 'Gemini 3.8 Flash') },
];
// Gemini's default thinking level bills about 80 hidden tokens for this one-word reply; tests ask for less.
async function lowGeminiThinking(context, usage) {
    await context.route(/generativelanguage\.googleapis\.com\/.*:generateContent/, async route => {
        const body = JSON.parse(route.request().postData());
        body.generationConfig = { ...body.generationConfig, thinkingConfig: { thinkingLevel: 'low' } };
        const response = await route.fetch({ postData: JSON.stringify(body) });
        const json = await response.json();
        usage.push(json.usageMetadata);
        await route.fulfill({ response, json });
    });
}

test.describe('Google replies', () => {
    test.skip(!env.VITE_GOOGLE_API_KEY, 'VITE_GOOGLE_API_KEY missing');
    test.beforeEach(({ extension: { ui } }) => ui.addKey('google', env.VITE_GOOGLE_API_KEY));

    test('Gemma shows its answer without its reasoning', async ({ extension: { ui } }) => {
        await ui.pickModel('gemma', model('GEMMA', 'Gemma 4 31B IT'));
        await ui.send('Reply with exactly the word PONG and nothing else.');
        await expect(ui.reply(0)).toContainText('PONG', { timeout: 90000 });
        expect(await ui.reply(0).locator('.prose').innerText()).toBe('PONG');
    });

    test('renders a generated image and edits it in the next message', async ({ extension: { page, ui } }) => {
        const sent = [];
        page.on('request', r => { if (r.url().includes(':generateContent')) sent.push(r.postDataJSON()); });
        const name = model('GOOGLE_IMAGE', 'Nano Banana 2 Lite');
        await ui.pickModel(name, name);
        await ui.send('Generate a small image of a plain red circle on a white background.');
        await expect(ui.reply(0).locator('img')).toHaveCount(1, { timeout: 120000 });
        await ui.send('Make the circle blue.');
        await expect(ui.reply(1).locator('img')).toHaveCount(1, { timeout: 120000 });
        expect(sent[1].contents[1].parts.some(p => p.inline_data)).toBe(true);
        // Two images of 1,120 tokens at 30 USD per million; without the image price the chat showed about 0.004 USD.
        const cost = await page.getByTestId('chat-cost').textContent();
        console.log('Google, two images:', cost);
        expect(Number(cost.split('$')[1])).toBeGreaterThan(0.06);
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/google-image.png` });
    });
});

test('each direct provider accepts every reasoning level the panel offers', async ({ extension: { page, ui } }) => {
    test.setTimeout(600000);
    const refused = [];
    const tried = [];
    page.on('response', r => { if (r.request().method() === 'POST' && r.status() >= 400) refused.push(`${r.status()} ${r.request().postData().slice(-160)}`); });
    for (const c of direct) {
        if (!env[c.key]) continue;
        await ui.addKey(c.provider, env[c.key]);
        await ui.newChat();
        await ui.pickModel(c.search, c.name);
        const select = page.getByRole('combobox', { name: 'Reasoning level' });
        const levels = await select.locator('option').evaluateAll(options => options.map(o => o.value));
        for (const [n, level] of levels.entries()) {
            await select.selectOption(level);
            await ui.send('Reply with exactly the word PONG and nothing else.');
            await expect(ui.reply(n)).toContainText('PONG', { timeout: 90000 });
            tried.push(`${c.provider}:${level || 'default'}`);
        }
    }
    test.info().annotations.push({ type: 'levels', description: tried.join(' ') });
    console.log(tried.join(' '));
    expect(refused).toEqual([]);
});

for (const c of direct) {
    test(`${c.provider} direct key answers text`, async ({ extension: { ui, context } }) => {
        test.skip(!env[c.key], `${c.key} missing`);
        const usage = [];
        if (c.provider === 'google') await lowGeminiThinking(context, usage);
        await ui.addKey(c.provider, env[c.key]);
        await ui.pickModel(c.search, c.name);
        await ui.send('Reply with exactly the word PONG and nothing else.');
        await expect(ui.reply(0)).toContainText('PONG', { timeout: 90000 });
        if (usage.length) test.info().annotations.push({ type: 'gemini usage', description: JSON.stringify(usage) });
    });
}
