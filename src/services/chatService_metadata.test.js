import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chatService } from './chatService';

// The panel passes request metadata in options; providers reject unknown body fields.
const METADATA = {
    modelMaxOutputTokens: 8192,
    lmStudioSearch: { integrationId: 'mcp/search' },
    webSearchConfig: { provider: 'brave', apiKey: 'k' },
};

const okResponse = (body) => ({
    ok: true,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
});

describe('chatService request metadata', () => {
    beforeEach(() => { global.fetch = vi.fn(); });

    it('keeps metadata out of the Anthropic request body', async () => {
        global.fetch.mockResolvedValue(okResponse({ content: [{ type: 'text', text: 'ok' }], usage: {} }));
        await chatService.sendMessage({
            provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', apiKey: 'k', model: 'claude-haiku',
            messages: [{ role: 'user', content: 'hi' }], options: { ...METADATA, temperature: 0.2 },
        });
        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        for (const key of Object.keys(METADATA)) expect(body).not.toHaveProperty(key);
        expect(body.temperature).toBe(0.2);
    });

    it('keeps metadata out of the Google generationConfig', async () => {
        global.fetch.mockResolvedValue(okResponse({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }));
        await chatService.sendMessage({
            provider: 'google', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', apiKey: 'k', model: 'gemini-flash',
            messages: [{ role: 'user', content: 'hi' }], options: { ...METADATA, temperature: 0.2 },
        });
        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        for (const key of Object.keys(METADATA)) expect(body.generationConfig).not.toHaveProperty(key);
        expect(body.generationConfig.temperature).toBe(0.2);
    });
});
