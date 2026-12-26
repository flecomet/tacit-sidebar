import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { chatService } from './chatService';

/**
 * Tests for Google (Gemini) provider payload formatting.
 * Ensures webSearchConfig is never sent to Google API.
 */
describe('chatService Google Provider', () => {
    const mockParams = {
        provider: 'google',
        baseUrl: 'https://generativelanguage.googleapis.com',
        apiKey: 'test-api-key',
        model: 'gemini-2.5-flash',
        messages: [{ role: 'user', content: 'What is the weather today?' }]
    };

    beforeEach(() => {
        global.fetch = vi.fn();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('should NOT include webSearchConfig in the payload sent to Google API', async () => {
        global.fetch.mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({
                candidates: [{ content: { parts: [{ text: 'Response' }] } }],
                usageMetadata: { totalTokenCount: 10 }
            })
        });

        await chatService.sendMessage({
            ...mockParams,
            options: {
                webSearch: true,
                webSearchConfig: {
                    provider: 'google',
                    apiKey: 'search-api-key',
                    cx: 'search-engine-id'
                },
                temperature: 0.7
            }
        });

        const call = global.fetch.mock.calls[0];
        const payload = JSON.parse(call[1].body);

        // webSearchConfig should NOT be in generationConfig
        expect(payload.generationConfig).not.toHaveProperty('webSearchConfig');

        // webSearch should NOT be in generationConfig either
        expect(payload.generationConfig).not.toHaveProperty('webSearch');

        // temperature should pass through
        expect(payload.generationConfig.temperature).toBe(0.7);

        // google_search tool should be enabled when webSearch is true
        expect(payload.tools).toEqual([{ google_search: {} }]);
    });

    it('should handle successful Google API response', async () => {
        global.fetch.mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({
                candidates: [{ content: { parts: [{ text: 'Hello from Gemini' }] } }],
                usageMetadata: { totalTokenCount: 42 }
            })
        });

        const result = await chatService.sendMessage(mockParams);

        expect(result.content).toBe('Hello from Gemini');
        expect(result.usage.total_tokens).toBe(42);
    });

    it('should throw on Google API error response', async () => {
        global.fetch.mockResolvedValue({
            ok: false,
            status: 400,
            text: () => Promise.resolve('{"error": {"message": "Invalid request"}}')
        });

        await expect(chatService.sendMessage(mockParams))
            .rejects.toThrow('Google API Error: 400');
    });

    it('reports input and output tokens (thinking counts as output)', async () => {
        global.fetch.mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({
                candidates: [{ content: { parts: [{ text: 'Response' }] } }],
                usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 5, thoughtsTokenCount: 3, totalTokenCount: 20 },
            }),
        });
        const res = await chatService.sendMessage({ ...mockParams, options: {} });
        expect(res.usage).toEqual({ input_tokens: 12, output_tokens: 8, total_tokens: 20 });
    });

    it('reports the image tokens, which have their own price', async () => {
        global.fetch.mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({
                candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } }] } }],
                usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 1395, totalTokenCount: 1410, candidatesTokensDetails: [{ modality: 'IMAGE', tokenCount: 1120 }] },
            }),
        });
        const res = await chatService.sendMessage({ ...mockParams, options: {} });
        expect(res.usage).toEqual({ input_tokens: 15, output_tokens: 1395, output_image_tokens: 1120, total_tokens: 1410 });
    });

    const replyWith = (candidate) => global.fetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ candidates: [candidate], usageMetadata: {} }) });

    it('leaves the reasoning parts out of the reply', async () => {
        replyWith({ content: { parts: [{ text: '*   Question\n    *   Constraint', thought: true }, { text: 'The answer' }, { text: ' is 4.' }] } });
        expect((await chatService.sendMessage(mockParams)).content).toBe('The answer is 4.');
    });

    it('returns a generated image in the text and as an attachment', async () => {
        replyWith({ content: { parts: [{ text: 'Here it is.' }, { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' }, thoughtSignature: 'sig' }] } });
        const res = await chatService.sendMessage(mockParams);
        expect(res.content).toBe('Here it is.\n\n![Generated Image](data:image/jpeg;base64,QUJD)');
        expect(res.attachments).toEqual([{ type: 'image', url: 'data:image/jpeg;base64,QUJD', name: 'generated_image.jpg' }]);
    });

    it.each([
        ['a blocked reply without content', { finishReason: 'SAFETY' }, 'SAFETY'],
        ['a reply with reasoning only', { finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'Hmm', thought: true }] } }, 'MAX_TOKENS'],
    ])('reports %s as an error', async (_, candidate, reason) => {
        replyWith(candidate);
        await expect(chatService.sendMessage(mockParams)).rejects.toThrow(reason);
    });

    it('sends an earlier generated image as an image part, not as base64 text', async () => {
        replyWith({ content: { parts: [{ text: 'ok' }] } });
        await chatService.sendMessage({ ...mockParams, messages: [
            { role: 'user', content: 'Draw a circle' },
            { role: 'assistant', content: 'Done.\n\n![Generated Image](data:image/png;base64,QUJD)' },
            { role: 'user', content: 'Make it blue' },
        ] });
        const { contents } = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(contents[1]).toEqual({ role: 'model', parts: [
            { text: 'Done.' },
            { inline_data: { mime_type: 'image/png', data: 'QUJD' }, thought_signature: 'skip_thought_signature_validator' },
        ] });
    });
});
