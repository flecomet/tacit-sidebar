// The legacy settings value can hold hundreds of MiB of history. Reading it one conversation at a time
// keeps the worker answering the panel and avoids holding the whole parsed history in memory.
const HISTORY_KEYS = ['sessions', 'messages'];
const SLICE_MS = 15;
const STRUCTURE = /["{}[\]]/g;
const damaged = () => new SyntaxError('Legacy history is not valid JSON');

function skipSpace(text, index) {
    for (;;) {
        const code = text.charCodeAt(index);
        if (code !== 32 && code !== 10 && code !== 13 && code !== 9) return index;
        index++;
    }
}

function endOfString(text, index) {
    let from = index + 1;
    for (;;) {
        const quote = text.indexOf('"', from);
        if (quote < 0) throw damaged();
        let slashes = 0;
        while (text.charCodeAt(quote - 1 - slashes) === 92) slashes++;
        if (slashes % 2 === 0) return quote + 1;
        from = quote + 1;
    }
}

// Finds where a value ends without parsing it; JSON.parse checks the slice later when it is needed.
function endOfValue(text, index) {
    const first = text[index];
    if (first === '"') return endOfString(text, index);
    if (first === '{' || first === '[') {
        let depth = 0;
        STRUCTURE.lastIndex = index;
        for (;;) {
            const match = STRUCTURE.exec(text);
            if (!match) throw damaged();
            const char = match[0];
            if (char === '"') STRUCTURE.lastIndex = endOfString(text, match.index);
            else if (char === '{' || char === '[') depth++;
            else if (--depth === 0) return match.index + 1;
        }
    }
    let end = index;
    while (end < text.length && !',}] \n\r\t'.includes(text[end])) end++;
    if (end === index) throw damaged();
    return end;
}

// Visits each member or element; the visitor returns where its value ends, so it can descend instead of skipping.
async function walk(text, index, open, close, visit) {
    if (text[index] !== open) throw damaged();
    index = skipSpace(text, index + 1);
    if (text[index] === close) return index + 1;
    for (;;) {
        let key;
        if (open === '{') {
            const keyEnd = endOfString(text, index);
            key = { raw: text.slice(index, keyEnd), name: JSON.parse(text.slice(index, keyEnd)) };
            index = skipSpace(text, keyEnd);
            if (text[index] !== ':') throw damaged();
            index = skipSpace(text, index + 1);
        }
        index = skipSpace(text, await visit(index, key));
        if (text[index] === ',') { index = skipSpace(text, index + 1); continue; }
        if (text[index] === close) return index + 1;
        throw damaged();
    }
}

/**
 * Calls onSession for each saved conversation of the legacy value, then for the active messages when no saved conversation owns them.
 * Returns whether the value holds history, and the value without it, as a string when it was given as one.
 */
export async function scanLegacyHistory(value, { onSession, sliceMs = SLICE_MS, now = () => performance.now(), yieldNow = () => new Promise(resolve => setTimeout(resolve, 0)) } = {}) {
    let sliceStart = now();
    const breathe = async () => {
        if (now() - sliceStart < sliceMs) return;
        await yieldNow();
        sliceStart = now();
    };
    const ids = [];
    const emit = async session => {
        ids.push(session?.id);
        if (onSession) await onSession({ ...session, messages: session.messages || [] });
        await breathe();
    };
    const orphan = async ({ currentSessionId, messages, model }) => {
        const owned = currentSessionId ? ids.includes(currentSessionId) : ids.length > 0;
        if (messages?.length && !owned && onSession) await onSession({ id: currentSessionId || 'legacy-orphan', title: 'Restored Chat', model, messages });
    };

    const text = typeof value === 'string' ? value : null;
    if (text === null || text[skipSpace(text, 0)] !== '{') {
        const parsed = text === null ? value : JSON.parse(text);
        const state = parsed?.state;
        if (!state || typeof state !== 'object' || !HISTORY_KEYS.some(key => key in state)) return { hasHistory: false, stripped: value };
        for (const session of state.sessions || []) await emit(session);
        await orphan(state);
        const kept = Object.fromEntries(Object.entries(state).filter(([key]) => !HISTORY_KEYS.includes(key)));
        const stripped = { ...parsed, state: kept };
        return { hasHistory: true, stripped: text === null ? stripped : JSON.stringify(stripped) };
    }

    let hasHistory = false;
    const top = [];
    const end = await walk(text, skipSpace(text, 0), '{', '}', async (start, key) => {
        if (key.name !== 'state' || text[start] !== '{') {
            const valueEnd = endOfValue(text, start);
            top.push(`${key.raw}:${text.slice(start, valueEnd)}`);
            return valueEnd;
        }
        const kept = [];
        const fields = {};
        const stateEnd = await walk(text, start, '{', '}', async (fieldStart, field) => {
            if (field.name === 'sessions' && text[fieldStart] === '[') {
                hasHistory = true;
                return walk(text, fieldStart, '[', ']', async elementStart => {
                    const elementEnd = endOfValue(text, elementStart);
                    if (onSession) await emit(JSON.parse(text.slice(elementStart, elementEnd)));
                    else await breathe();
                    return elementEnd;
                });
            }
            const fieldEnd = endOfValue(text, fieldStart);
            if (HISTORY_KEYS.includes(field.name)) hasHistory = true;
            else kept.push(`${field.raw}:${text.slice(fieldStart, fieldEnd)}`);
            if (['messages', 'currentSessionId', 'model'].includes(field.name)) fields[field.name] = JSON.parse(text.slice(fieldStart, fieldEnd));
            return fieldEnd;
        });
        await orphan(fields);
        top.push(`${key.raw}:{${kept.join(',')}}`);
        return stateEnd;
    });
    if (skipSpace(text, end) !== text.length) throw damaged();
    return { hasHistory, stripped: hasHistory ? `{${top.join(',')}}` : value };
}
