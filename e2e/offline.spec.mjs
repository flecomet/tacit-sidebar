// Replays the manual feature validation against mocked providers. No network, no keys, no cost.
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
