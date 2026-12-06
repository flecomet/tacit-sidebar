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
        const name = model('IMAGE', 'Google: Nano Banana 2 (Gemini 3.1 Flash Image)');
        await ui.pickModel('Flash Image', name);
        await ui.send('Generate a small image of a plain red circle on a white background.');
        await expect(ui.reply(0).locator('img')).toHaveCount(1, { timeout: 120000 });
        expect(sent[0].modalities).toEqual(['image', 'text']);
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
