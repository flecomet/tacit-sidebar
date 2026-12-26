// Replays the manual feature validation against mocked providers. No network, no keys, no cost.
import { createServer } from 'node:http';
import { test, expect } from './support/extension.mjs';
import { IMAGE_MODEL, TEXT_MODEL } from './support/mockProviders.mjs';

const fixture = (name) => new URL(`./fixtures/${name}`, import.meta.url).pathname;
const chatBodies = (requests, pattern) => requests.filter(r => r.method === 'POST' && pattern.test(r.url)).map(r => r.body);

test.describe('panel shell', () => {
    test('opens without errors and keeps the text box usable at every panel width', async ({ extension: { page, errors } }) => {
        for (const width of [320, 400, 500, 700]) {
            await page.setViewportSize({ width, height: 700 });
            const box = await page.getByRole('textbox', { name: /Ask/ }).boundingBox();
            const send = await page.getByRole('button', { name: 'Send' }).boundingBox();
            expect(box.width, `text box width at ${width} px`).toBeGreaterThanOrEqual(180);
            expect(send.x + send.width, `send button inside ${width} px`).toBeLessThanOrEqual(width);
        }
        expect(errors).toEqual([]);
    });

    test('keeps the history buttons inside a 216 px panel, the opening width in Firefox ESR 153', async ({ extension: { page } }) => {
        await page.setViewportSize({ width: 216, height: 700 });
        await page.getByRole('button', { name: 'Chat history' }).click();
        const sidebar = page.getByRole('heading', { name: 'History' }).locator('xpath=ancestor::div[.//input][1]');
        await expect.poll(() => sidebar.evaluate(element => element.getBoundingClientRect().left)).toBe(0);
        for (const button of await sidebar.getByRole('button').all()) {
            const box = await button.boundingBox();
            expect(box.x + box.width).toBeLessThanOrEqual(216);
        }
    });

    test('opens an empty chat with Cmd or Ctrl+Shift+O', async ({ extension: { page, ui } }) => {
        await ui.addKey('anthropic', 'mock-key');
        await ui.pickModel('haiku', 'Claude Haiku 4.5');
        await ui.send('ping');
        await expect(ui.reply(0)).toContainText('MOCK_ANTHROPIC');
        await page.keyboard.press('ControlOrMeta+Shift+KeyO');
        await expect(ui.messages('user')).toHaveCount(0);
        await page.keyboard.type('next question');
        await expect(page.getByRole('textbox', { name: /Ask/ })).toHaveValue('next question');
    });

    test('closes the history sidebar on Escape', async ({ extension: { page } }) => {
        await page.getByRole('button', { name: 'Chat history' }).click();
        const sidebar = page.getByRole('heading', { name: 'History' });
        await expect(sidebar).toBeVisible();
        await page.getByPlaceholder('Search chats...').focus();
        await page.keyboard.press('Escape');
        await expect(sidebar).toBeHidden();
    });
});

test.describe('OpenRouter', () => {
    test.beforeEach(async ({ extension: { ui } }) => {
        await ui.addKey('OpenRouter', 'sk-or-mock', { label: 'EU', eu: true });
    });

    test('loads the key catalogue, sorts by price and filters by tier', async ({ extension: { page, ui, requests } }) => {
        expect(requests.some(r => r.url.startsWith('https://eu.openrouter.ai/api/v1/models/user'))).toBe(true);
        await ui.combo().click();
        await expect(page.getByText(/\d+ models/)).toBeVisible();
        await page.getByRole('button', { name: 'Sort by price' }).click();
        await expect(page.getByText('Sorted by price').first()).toBeVisible();
        await page.getByRole('button', { name: /^Price/ }).click();
        await page.getByRole('button', { name: /^Free \(\d+\)/ }).click();
        await expect(page.getByRole('button', { name: /^Price: Free/ })).toBeVisible();
    });

    test('narrows the list by dragging the thumbs of the price slider', async ({ extension: { page, ui } }) => {
        await ui.combo().click();
        await page.getByRole('button', { name: /^Price/ }).click();
        const count = async () => Number((await page.getByText(/^\d+ models$/).textContent()).split(' ')[0]);
        const all = await count();
        const box = await page.getByRole('slider', { name: /^Maximum input price/ }).boundingBox();
        const y = box.y + box.height / 2;
        const drag = async (from, to) => {
            await page.mouse.move(box.x + from, y);
            await page.mouse.down();
            await page.mouse.move(box.x + to, y, { steps: 5 });
            await page.mouse.up();
        };
        await drag(box.width - 7, box.width / 2);
        const capped = await count();
        expect(capped).toBeLessThan(all);
        await drag(7, box.width / 4);
        expect(await count()).toBeLessThan(capped);
        await expect(ui.combo()).toHaveAttribute('aria-expanded', 'true');
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/sliders.png` });
        await page.getByRole('button', { name: 'Clear', exact: true }).click();
        expect(await count()).toBe(all);
    });

    test('streams a text reply, shows its cost and keeps it after reload', async ({ extension: { page, ui, requests } }) => {
        await ui.pickModel('GPT-6.1 Sol', 'OpenAI: GPT-6.1 Sol');
        await ui.send('Hello HISTORY_MARKER');
        await expect(ui.reply(0)).toContainText('MOCK_REPLY to: Hello HISTORY_MARKER');
        await expect(page.getByTestId('chat-cost')).toBeVisible();
        const [body] = chatBodies(requests, /openrouter\.ai\/api\/v1\/chat\/completions/);
        expect(body).toMatchObject({ model: TEXT_MODEL, stream: true });
        expect(body).not.toHaveProperty('modelMaxOutputTokens');
        expect(body.messages.filter(m => m.role === 'user'), 'the new message is sent once').toHaveLength(1);

        await page.reload();
        await expect(page.getByText('Hello HISTORY_MARKER', { exact: true })).toBeVisible();
        await page.locator('button:has(svg.lucide-menu)').click();
        await expect(page.getByRole('heading', { name: 'History' })).toBeVisible();
        await expect(page.getByText(/Hello HISTORY_MARKER/).last()).toBeVisible();
    });

    test('editing a message resends the history up to that message once', async ({ extension: { page, ui, requests } }) => {
        await ui.pickModel('GPT-6.1 Sol', 'OpenAI: GPT-6.1 Sol');
        await ui.send('first question');
        await expect(ui.reply(0)).toContainText('MOCK_REPLY');
        await ui.send('second question');
        await expect(ui.reply(1)).toContainText('MOCK_REPLY');
        await ui.messages('user').nth(1).hover();
        await ui.messages('user').nth(1).getByTitle('Edit message').click();
        await ui.messages('user').nth(1).locator('textarea').fill('second question, edited');
        await ui.messages('user').nth(1).getByTitle('Regenerate response').click();
        await expect(ui.reply(1)).toContainText('second question, edited');
        const last = chatBodies(requests, /chat\/completions/).at(-1);
        expect(last.messages.map(m => m.content)).toEqual(['first question', expect.stringContaining('MOCK_REPLY'), 'second question, edited']);
    });

    test('sends an image as image_url and extracts PDF and Markdown text', async ({ extension: { ui, requests } }) => {
        await ui.pickModel('GPT-6.1 Sol', 'OpenAI: GPT-6.1 Sol');
        await ui.attach(fixture('logo.png'));
        await ui.send('Describe the image');
        await expect(ui.reply(0)).toContainText('MOCK_REPLY');
        await ui.attach(fixture('secret.pdf'));
        await ui.attach(fixture('notes.md'));
        await ui.send('Read the files');
        await expect(ui.reply(1)).toContainText('MOCK_REPLY');

        const bodies = chatBodies(requests, /chat\/completions/);
        const imageTurn = JSON.stringify(bodies[0].messages);
        expect(imageTurn).toContain('"type":"image_url"');
        expect(imageTurn).toMatch(/data:image\/(png|jpeg);base64,/);
        expect(bodies[0].messages.filter(m => m.role === 'user')).toHaveLength(1);
        const fileTurn = JSON.stringify(bodies[1].messages.at(-1));
        expect(fileTurn).toContain('ZEBRA42');
        expect(fileTurn).toContain('HERON-7');
    });

    test('renders an image generated by an image-output model', async ({ extension: { page, ui, requests } }) => {
        await ui.pickModel('3.1 Flash Image', 'Google: Nano Banana 2 (Gemini 3.1 Flash Image)');
        await ui.send('Draw a red circle');
        await expect(ui.reply(0)).toContainText('Here is your image.');
        expect(chatBodies(requests, /chat\/completions/)[0].modalities).toEqual(['image', 'text']);
        await expect(ui.reply(0).locator('img[src^="data:image/png"]')).toHaveCount(1);
        await page.reload();
        await expect(page.locator('[data-message-role=assistant] img[src^="data:image/png"]')).toHaveCount(1);
        await ui.send('Make it blue');
        await expect(ui.reply(1)).toContainText('Here is your image.');
        const { messages } = chatBodies(requests, /chat\/completions/)[1];
        expect(messages[1]).toEqual({ role: 'assistant', content: 'Here is your image.' });
        expect(messages[2].content.map(part => part.type)).toEqual(['text', 'image_url']);
    });

    test('web search adds no plugin on the EU endpoint', async ({ extension: { page, ui, requests } }) => {
        await ui.pickModel('GPT-6.1 Sol', 'OpenAI: GPT-6.1 Sol');
        await page.getByRole('button', { name: 'Enable Web Search' }).click();
        await ui.send('What happened today?');
        await expect(ui.reply(0)).toContainText('MOCK_REPLY');
        const [body] = chatBodies(requests, /chat\/completions/);
        expect(body).not.toHaveProperty('plugins');
    });

    test('imports the text of the active tab', async ({ extension: { context, page, ui, requests } }) => {
        const site = await context.newPage();
        await site.goto('https://example.test/article');
        await site.bringToFront();
        await page.getByTitle('Import current page text').click();
        await expect(page.getByText(/Page Context: Mock Article/)).toBeVisible();
        await ui.pickModel('GPT-6.1 Sol', 'OpenAI: GPT-6.1 Sol');
        await ui.send('When does it open?');
        await expect(ui.reply(0)).toContainText('MOCK_REPLY');
        const [body] = chatBodies(requests, /chat\/completions/);
        expect(JSON.stringify(body.messages)).toContain('NINE_O_CLOCK');
    });
});

test.describe('local models', () => {
    test('the list loads when the server starts after the panel', async ({ extension: { context, page, ui } }) => {
        const server = createServer((request, response) => response.setHeader('Content-Type', 'application/json').end(JSON.stringify({ data: [{ id: 'late-model' }] })));
        const listen = (port) => new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
        await listen(0);
        const { port } = server.address();
        await new Promise(resolve => server.close(resolve));
        await context.route(`http://127.0.0.1:${port}/**`, route => route.continue());
        await page.evaluate(localBaseUrl => chrome.storage.local.set({
            'tacit-storage': JSON.stringify({ state: { providerMode: 'local', localBaseUrl, model: 'late-model' }, version: 5 }),
        }), `http://127.0.0.1:${port}/v1`);
        await page.reload();
        try {
            await ui.combo().click();
            await expect(page.getByText('Could not load models from the local server.')).toBeVisible();
            const prompt = page.getByRole('textbox', { name: /Ask/ });
            await prompt.click();
            await expect(ui.combo()).toHaveAttribute('aria-expanded', 'false');
            await listen(port);
            await ui.combo().click();
            await expect(page.getByTestId('selected-model')).toContainText('late-model');
            await prompt.click();
            await expect(ui.combo()).toHaveValue('late-model');
        } finally {
            server.closeAllConnections();
            server.close();
        }
    });

    // A real server, because intercepted requests do not show the headers that reach the network.
    test('local models receive no Origin and a site keeps its own', async ({ extension: { context, page, ui } }) => {
        const received = [];
        const server = createServer((request, response) => {
            received.push({ path: request.url, method: request.method, host: request.headers.host, origin: request.headers.origin });
            request.resume();
            if (request.url === '/site') return response.setHeader('Content-Type', 'text/html').end('<title>Site</title>');
            response.setHeader('Content-Type', 'application/json');
            if (request.url.endsWith('/models')) return response.end(JSON.stringify({ data: [{ id: 'mock-model' }] }));
            return response.end(JSON.stringify({ choices: [{ message: { content: `MOCK_LOCAL from ${request.headers.host}` } }] }));
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address();
        try {
            for (const host of [`localhost:${port}`, `127.0.0.1:${port}`]) {
                // The latest route wins, so this server is reached while the mocks answer everything else.
                await context.route(`http://${host}/**`, route => route.continue());
                await page.evaluate(localBaseUrl => chrome.storage.local.set({
                    'tacit-storage': JSON.stringify({ state: { providerMode: 'local', localBaseUrl, model: 'mock-model' }, version: 5 }),
                }), `http://${host}/v1`);
                await page.reload();
                await ui.send('ping');
                await expect(ui.reply(0)).toContainText(`MOCK_LOCAL from ${host}`);
                const chat = received.filter(r => r.host === host && r.path === '/v1/chat/completions' && r.method === 'POST');
                expect(chat.map(r => r.origin), `Origin sent to ${host}`).toEqual([undefined]);
            }

            const site = await context.newPage();
            for (const [from, to] of [['127.0.0.1', 'localhost'], ['localhost', '127.0.0.1']]) {
                await site.goto(`http://${from}:${port}/site`);
                await site.evaluate(url => fetch(url, { method: 'POST', body: 'x' }).catch(() => {}), `http://${to}:${port}/from-site`);
                expect(received.at(-1)).toEqual({ path: '/from-site', method: 'POST', host: `${to}:${port}`, origin: `http://${from}:${port}` });
            }
        } finally {
            server.closeAllConnections();
            server.close();
        }
    });
});

test.describe('stop generation', () => {
    test.use({ mockOptions: { slowStreamMs: 8000 } });
    test('stops a slow stream and re-enables sending', async ({ extension: { page, ui } }) => {
        await ui.addKey('OpenRouter', 'sk-or-mock', { label: 'EU', eu: true });
        await ui.pickModel('GPT-6.1 Sol', 'OpenAI: GPT-6.1 Sol');
        await ui.send('Write a long story');
        await page.getByRole('button', { name: 'Stop' }).click();
        await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
        await expect(ui.messages('assistant').filter({ hasText: 'MOCK_REPLY' })).toHaveCount(0);
    });
});

test.describe('direct providers', () => {
    const cases = [
        { provider: 'openai', search: 'gpt-6.1-sol', model: 'gpt-6.1-sol', reply: 'MOCK_OPENAI', url: /api\.openai\.com\/v1\/chat\/completions/ },
        { provider: 'anthropic', search: 'Haiku', model: null, reply: 'MOCK_ANTHROPIC', url: /api\.anthropic\.com\/v1\/messages/ },
        { provider: 'google', search: 'Flash', model: null, reply: 'MOCK_GOOGLE', url: /generativelanguage\.googleapis\.com\/.*:generateContent/ },
    ];
    test('sends the reasoning level chosen for the model, also after a reload', async ({ extension: { page, ui, requests } }) => {
        await ui.addKey('anthropic', 'mock-key');
        await ui.pickModel('Opus 5.5', 'Claude Opus 5.5');
        await ui.send('first');
        await expect(ui.reply(0)).toContainText('MOCK_ANTHROPIC');
        await page.getByRole('combobox', { name: 'Reasoning level' }).selectOption('low');
        if (process.env.SHOTS) for (const width of [400, 320]) {
            await page.setViewportSize({ width, height: 850 });
            await page.screenshot({ path: `${process.env.SHOTS}/reasoning-${width}.png` });
        }
        await page.reload();
        await expect(page.getByRole('combobox', { name: 'Reasoning level' })).toHaveValue('low');
        await ui.send('second');
        await expect(ui.reply(1)).toContainText('MOCK_ANTHROPIC');
        const [first, second] = chatBodies(requests, /api\.anthropic\.com\/v1\/messages/);
        expect(first).not.toHaveProperty('thinking');
        expect(second).toMatchObject({ thinking: { type: 'adaptive' }, output_config: { effort: 'low' } });
    });

    for (const c of cases) {
        test(`${c.provider} answers and receives no panel metadata`, async ({ extension: { page, ui, requests } }) => {
            await ui.addKey(c.provider, 'mock-key');
            await ui.newChat();
            await ui.combo().click();
            await ui.combo().fill(c.search);
            const option = c.model ? page.getByText(c.model, { exact: true }).first() : page.locator('[data-model-id]').first();
            await (await option.count() ? option : page.getByText(new RegExp(c.search, 'i')).nth(1)).click();
            await ui.send('ping');
            await expect(ui.reply(0)).toContainText(c.reply);
            const body = JSON.stringify(chatBodies(requests, c.url)[0]);
            expect(body).not.toContain('modelMaxOutputTokens');
            expect(body).not.toContain('lmStudioSearch');
        });
    }
});
