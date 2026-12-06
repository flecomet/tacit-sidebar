import { describe, it, expect } from 'vitest';
import { scanLegacyHistory } from './legacyHistory';

// Reference reading: the whole value parsed at once, as before the scan existed.
function parsedSessions(value) {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    const state = parsed?.state || {};
    const sessions = [...(state.sessions || [])];
    const owned = state.currentSessionId ? sessions.some(s => s.id === state.currentSessionId) : sessions.length > 0;
    if (state.messages?.length && !owned) sessions.push({ id: state.currentSessionId || 'legacy-orphan', title: 'Restored Chat', model: state.model, messages: state.messages });
    return sessions.map(s => ({ ...s, messages: s.messages || [] }));
}

async function collect(value, options) {
    const sessions = [];
    const result = await scanLegacyHistory(value, { onSession: async s => { sessions.push(s); }, ...options });
    return { sessions, ...result };
}

const tricky = [
    'plain',
    'quote " inside',
    'ends with backslash \\',
    'escaped quote at end \\"',
    'brackets ] } [ { and , commas',
    'unicode é 🙂 ' + String.fromCharCode(0x2028),
    'line\nbreak\ttab',
];
const state = {
    apiKeys: { openrouter: 'enc:abc' },
    sessions: [
        { id: 's1', title: 'One', updatedAt: 1, messages: tricky.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content, files: [{ name: 'a]{.png', content: 'data:image/png;base64,AAA' }] })) },
        { id: 's2', title: 'No messages' },
        { id: 's3', title: 'Nested', messages: [{ role: 'user', content: [{ type: 'text', text: '}}' }], metadata: { a: [1, [2, { b: null }]], ok: true, n: -1.5e3 } }] },
    ],
    currentSessionId: 's1',
    messages: [{ role: 'user', content: 'active copy' }],
    model: 'm',
    prompts: ['p"1', 'p2'],
};
const blob = value => JSON.stringify({ state: value, version: 3 });

describe('scanLegacyHistory', () => {
    it('reads the same sessions as a full parse', async () => {
        const value = blob(state);
        expect((await collect(value)).sessions).toEqual(parsedSessions(value));
    });

    it('reads pretty-printed JSON', async () => {
        const value = JSON.stringify({ version: 3, state }, null, 2);
        expect((await collect(value)).sessions).toEqual(parsedSessions(value));
    });

    it('reads an already parsed object', async () => {
        const value = { state, version: 3 };
        expect((await collect(value)).sessions).toEqual(parsedSessions(value));
    });

    it('restores active messages that belong to no saved session', async () => {
        for (const current of ['gone', undefined]) {
            const value = blob({ sessions: current ? [{ id: 's1', messages: [] }] : [], currentSessionId: current, messages: [{ role: 'user', content: 'orphan' }], model: 'm' });
            const { sessions } = await collect(value);
            expect(sessions).toEqual(parsedSessions(value));
            expect(sessions.at(-1)).toMatchObject({ id: current || 'legacy-orphan', title: 'Restored Chat', model: 'm' });
        }
    });

    it('returns the value without sessions and messages', async () => {
        const { hasHistory, stripped } = await collect(blob(state));
        const expected = JSON.parse(blob(state));
        delete expected.state.sessions;
        delete expected.state.messages;
        expect(hasHistory).toBe(true);
        expect(typeof stripped).toBe('string');
        expect(JSON.parse(stripped)).toEqual(expected);
    });

    it('strips an object value without changing its other fields', async () => {
        const { hasHistory, stripped } = await collect({ state, version: 3 });
        expect(hasHistory).toBe(true);
        expect(stripped).toEqual({ state: { apiKeys: state.apiKeys, currentSessionId: 's1', model: 'm', prompts: state.prompts }, version: 3 });
    });

    it('reports no history for settings without sessions or messages', async () => {
        for (const value of [blob({ model: 'm' }), JSON.stringify({ version: 3 }), undefined, null]) {
            const { hasHistory, sessions } = await collect(value);
            expect(hasHistory).toBe(false);
            expect(sessions).toEqual([]);
        }
    });

    it('rejects a damaged value', async () => {
        await expect(collect('{"state":{"sessions":[{"id":"s1"')).rejects.toThrow();
        await expect(collect('{"state":{"sessions":[{"id":"s1"} {"id":"s2"}]}}')).rejects.toThrow();
    });

    it('returns to the event loop between conversations once a time slice is used', async () => {
        const many = blob({ sessions: Array.from({ length: 50 }, (_, i) => ({ id: 's' + i, messages: [{ role: 'user', content: 'x'.repeat(1000) }] })) });
        let timerRan = false;
        let sessionsBeforeTimer = 0;
        setTimeout(() => { timerRan = true; }, 0);
        await scanLegacyHistory(many, { sliceMs: 0, onSession: async () => { if (!timerRan) sessionsBeforeTimer++; } });
        expect(timerRan).toBe(true);
        expect(sessionsBeforeTimer).toBeLessThan(50);
    });

    it('reports history without a session callback', async () => {
        expect((await scanLegacyHistory(blob(state))).hasHistory).toBe(true);
    });
});
