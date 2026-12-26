// Minimal client for Marionette, the automation protocol built into Firefox. Playwright loads extensions in Chromium only.
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';

const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Launching the installed Firefox could apply a pending update, so tests always run a copy.
export function copyFirefox(app, directory) {
    const copy = join(directory, 'Firefox.app');
    execFileSync('cp', ['-cR', app, copy]);
    return join(copy, 'Contents/MacOS/firefox');
}

export async function waitFor(what, probe, timeout = 15000) {
    const deadline = Date.now() + timeout;
    let last;
    while (Date.now() < deadline) {
        try {
            last = await probe();
            if (last) return last;
        } catch (error) {
            last = error;
        }
        await sleep(50);
    }
    throw new Error(`Timed out waiting for ${what}${last instanceof Error ? `: ${last.message}` : ''}`);
}

async function freePort() {
    const server = createServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    await new Promise(resolve => server.close(resolve));
    return port;
}

function openConnection(port) {
    const socket = connect(port, '127.0.0.1');
    const pending = new Map();
    let buffer = Buffer.alloc(0);
    let nextId = 0;
    const failAll = (error) => {
        for (const { reject } of pending.values()) reject(error);
        pending.clear();
    };
    const ready = new Promise((resolve, reject) => {
        socket.once('error', reject);
        // Firefox greets with its protocol version before any command.
        pending.set('hello', { resolve, reject });
    });
    socket.on('error', failAll);
    socket.on('close', () => failAll(new Error('Firefox closed the Marionette connection')));
    socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (true) {
            const colon = buffer.indexOf(58);
            if (colon < 0) return;
            const end = colon + 1 + Number(buffer.subarray(0, colon));
            if (buffer.length < end) return;
            const message = JSON.parse(buffer.subarray(colon + 1, end));
            buffer = buffer.subarray(end);
            const [id, error, result] = Array.isArray(message) ? message.slice(1) : ['hello', null, message];
            const request = pending.get(id);
            pending.delete(id);
            if (error) request?.reject(new Error(`${error.error}: ${error.message}`));
            else request?.resolve(result);
        }
    });
    const send = (command, parameters = {}) => new Promise((resolve, reject) => {
        const id = ++nextId;
        pending.set(id, { resolve, reject });
        const text = JSON.stringify([0, id, command, parameters]);
        socket.write(`${Buffer.byteLength(text)}:${text}`);
    });
    return ready.then(() => ({ send, close: () => socket.destroy() }));
}

export async function launchFirefox({ binary, profile, prefs = {} }) {
    const port = await freePort();
    const lines = Object.entries({ ...prefs, 'marionette.port': port })
        .map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});`);
    writeFileSync(join(profile, 'user.js'), lines.join('\n') + '\n');
    const child = spawn(binary, ['--headless', '--no-remote', '--marionette', '--profile', profile], {
        // Without this variable Firefox refuses scripts in its own window.
        env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
        stdio: ['ignore', 'ignore', 'ignore'],
    });
    const exited = new Promise(resolve => child.once('exit', resolve));
    const { send, close } = await waitFor('Marionette', () => {
        if (child.exitCode !== null) throw new Error(`Firefox exited with code ${child.exitCode}`);
        return openConnection(port);
    }, 60000);
    const { capabilities } = await send('WebDriver:NewSession', { capabilities: { alwaysMatch: { unhandledPromptBehavior: 'ignore' } } });
    await send('WebDriver:SetTimeouts', { script: 60000, implicit: 0, pageLoad: 60000 });

    let context = 'content';
    const inContext = async (value, run) => {
        const previous = context;
        if (previous !== value) await send('Marionette:SetContext', { value });
        context = value;
        try {
            return await run();
        } finally {
            if (previous !== value) await send('Marionette:SetContext', { value: previous });
            context = previous;
        }
    };
    const evaluate = async (fn, args) => {
        const { value } = await send('WebDriver:ExecuteAsyncScript', {
            script: `const done = arguments[arguments.length - 1];
                (async () => (${fn})(...[...arguments].slice(0, -1)))().then(value => done({ value }), error => done({ error: String(error) }));`,
            args,
        });
        if (value.error) throw new Error(value.error);
        return value.value;
    };
    // Accepts a CSS selector or an XPath, and retries until the element exists and takes the action.
    const act = (command, target, parameters = {}) => waitFor(target, async () => {
        const { value } = await send('WebDriver:FindElement', { using: target.startsWith('/') ? 'xpath' : 'css selector', value: target });
        await send(command, { id: value[ELEMENT], ...parameters });
        return true;
    });
    return {
        version: capabilities.browserVersion,
        send,
        /** Runs a function in the current tab. */
        page: (fn, ...args) => inContext('content', () => evaluate(fn, args)),
        /** Runs a function in the browser window, with full privileges. */
        browser: (fn, ...args) => inContext('chrome', () => evaluate(fn, args)),
        installAddon: async (path) => (await send('Addon:Install', { path, temporary: true })).value,
        goto: (url) => send('WebDriver:Navigate', { url }),
        click: (target) => inContext('content', () => act('WebDriver:ElementClick', target)),
        type: (target, text) => inContext('content', () => act('WebDriver:ElementSendKeys', target, { text })),
        /** Clicks part of the browser window, such as a toolbar button. */
        clickBrowser: (target) => inContext('chrome', () => act('WebDriver:ElementClick', target)),
        async quit() {
            await send('Marionette:Quit', { flags: ['eForceQuit'] }).catch(() => {});
            close();
            await Promise.race([exited, sleep(15000)]);
            if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
            await exited;
        },
    };
}
