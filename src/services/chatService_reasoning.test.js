import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chatService } from './chatService';

const luna = { reasoning: { supported_efforts: ['high', 'low', 'none'] } };
const ok = { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: 'hi' } }] }) };
const send = (options) => chatService.sendMessage({
    provider: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'q' }], options,
});
const bodies = () => fetch.mock.calls.map(([, init]) => JSON.parse(init.body));

describe('chatService reasoning level', () => {
    beforeEach(() => { global.fetch = vi.fn().mockResolvedValue(ok); });

    it('sends the chosen level, and no reasoning field by default', async () => {
        await send({ reasoningChoice: { model: luna, level: 'none' } });
        await send({ reasoningChoice: { model: luna, level: undefined } });
        expect(bodies()[0].reasoning_effort).toBe('none');
        expect(bodies()[1]).toEqual({ model: 'm', messages: [{ role: 'user', content: 'q' }] });
    });

    it('sends the message again with the default when the model refuses the level, and says so', async () => {
        fetch.mockResolvedValueOnce({ ok: false, status: 400, text: async () => "Unsupported value: 'reasoning_effort'" });
        const res = await send({ reasoningChoice: { model: luna, level: 'low' } });
        expect(res.content).toBe('hi');
        expect(res.fallbackNotice).toMatch(/refused the chosen reasoning level/);
        expect(bodies()[1]).not.toHaveProperty('reasoning_effort');
    });

    it('does not repeat a request that failed for another reason', async () => {
        fetch.mockResolvedValue({ ok: false, status: 429, text: async () => 'rate limited' });
        await expect(send({ reasoningChoice: { model: luna, level: 'low' } })).rejects.toThrow('429');
        expect(fetch).toHaveBeenCalledTimes(1);
    });
});
