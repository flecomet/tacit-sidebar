// Offline stand-ins for every provider endpoint the panel calls, served through Playwright routing.
import { readFileSync } from 'node:fs';

const fixture = (name) => JSON.parse(readFileSync(new URL(`../../src/services/__fixtures__/${name}-models.json`, import.meta.url), 'utf8'));
// 1x1 red PNG, returned as a generated image.
export const RED_PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
export const IMAGE_MODEL = 'google/gemini-3.1-flash-image';
export const TEXT_MODEL = 'openai/gpt-6.1-sol';

const sse = (chunks) => chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
const lastUserText = (body) => {
    const user = [...(body.messages || body.contents || [])].reverse().find(m => m.role === 'user');
    const content = user?.content ?? user?.parts;
    if (typeof content === 'string') return content;
    return (content || []).map(p => p.text || '').join(' ');
};

export async function installMockProviders(context, { slowStreamMs = 0 } = {}) {
    const requests = [];
    const record = (route) => { const r = route.request(); const entry = { url: r.url(), method: r.method(), body: r.postDataJSON?.() ?? null }; requests.push(entry); return entry; };
    const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

    await context.route(/^https?:\/\//, async (route) => {
        const entry = record(route);
        const url = new URL(entry.url);
        const path = url.pathname;
        const body = entry.body || {};

        if (url.hostname.endsWith('openrouter.ai')) {
            if (path.endsWith('/models') || path.endsWith('/models/user')) return json(route, fixture('openrouter'));
            if (path.endsWith('/chat/completions')) {
                const text = lastUserText(body);
                const reply = `MOCK_REPLY to: ${text.slice(0, 80)}`;
                const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.00042 };
                if (body.model === IMAGE_MODEL) {
                    const chunks = [{ choices: [{ delta: { content: 'Here is your image.' } }] }, { choices: [{ delta: { images: [{ type: 'image_url', image_url: { url: RED_PIXEL } }] } }] }, { choices: [{ delta: {} , finish_reason: 'stop' }], usage }];
                    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse(chunks) });
                }
                if (body.stream) {
                    if (slowStreamMs) await new Promise(r => setTimeout(r, slowStreamMs));
                    const words = reply.split(' ').map((w, i) => ({ choices: [{ delta: { content: (i ? ' ' : '') + w } }] }));
                    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse([...words, { choices: [{ delta: {}, finish_reason: 'stop' }], usage }]) });
                }
                return json(route, { choices: [{ message: { content: reply } }], usage });
            }
        }
        if (url.hostname === 'api.openai.com') {
            if (path.endsWith('/models')) return json(route, fixture('openai'));
            if (path.endsWith('/chat/completions')) return json(route, { choices: [{ message: { content: `MOCK_OPENAI to: ${lastUserText(body)}` } }], usage: { prompt_tokens: 3, completion_tokens: 3 } });
            if (path.endsWith('/responses')) return json(route, { output: [{ type: 'message', content: [{ type: 'output_text', text: 'MOCK_OPENAI_SEARCH' }] }] });
        }
        if (url.hostname === 'api.anthropic.com') {
            if (path.endsWith('/models')) return json(route, fixture('anthropic'));
            if (path.endsWith('/messages')) return json(route, { content: [{ type: 'text', text: `MOCK_ANTHROPIC to: ${lastUserText(body)}` }], usage: { input_tokens: 3, output_tokens: 3 } });
        }
        if (url.hostname === 'generativelanguage.googleapis.com') {
            if (path.endsWith('/models')) return json(route, fixture('google'));
            if (path.includes(':generateContent') || path.includes(':streamGenerateContent')) return json(route, { candidates: [{ content: { parts: [{ text: `MOCK_GOOGLE to: ${lastUserText(body)}` }] } }], usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 3 } });
        }
        if (url.hostname === 'example.test') {
            return route.fulfill({ status: 200, contentType: 'text/html', body: '<html><head><title>Mock Article</title></head><body><h1>Mock Article</h1><p>The museum opens at NINE_O_CLOCK.</p></body></html>' });
        }
        return route.fulfill({ status: 404, body: 'not mocked' });
    });
    return requests;
}
