// Playwright fixtures that load the built extension (dist/) into a fresh Chromium profile.
import { test as base, chromium, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { installMockProviders } from './mockProviders.mjs';

const dist = resolve(new URL('../../dist', import.meta.url).pathname);

export const test = base.extend({
    mockOptions: [{}, { option: true }],
    live: [false, { option: true }],
    extension: async ({ mockOptions, live }, use) => {
        const profile = await mkdtemp(join(tmpdir(), 'tacit-e2e-'));
        const context = await chromium.launchPersistentContext(profile, {
            channel: 'chromium',
            headless: !process.env.HEADED,
            args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
        });
        const requests = live ? [] : await installMockProviders(context, mockOptions);
        let [worker] = context.serviceWorkers();
        worker ||= await context.waitForEvent('serviceworker');
        const panelUrl = `chrome-extension://${new URL(worker.url()).host}/src/sidepanel/index.html`;
        const page = await context.newPage();
        await page.setViewportSize({ width: 400, height: 850 });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(panelUrl);
        await page.getByLabel('Settings').waitFor();
        await use({ context, page, panelUrl, requests, errors, ui: panelUi(page) });
        await context.close();
        await rm(profile, { recursive: true, force: true });
    },
});
export { expect };

export function panelUi(page) {
    const combo = () => page.getByRole('combobox', { name: 'Search model...' });
    const ui = {
        messages: (role) => page.locator(`[data-message-role=${role}]`),
        reply: (n) => ui.messages('assistant').nth(n),
        async openSettings() { await page.getByLabel('Settings').click(); },
        async closeSettings() { await page.getByLabel('Close Settings').click(); },
        async addKey(provider, key, { label = 'test', eu = false } = {}) {
            await ui.openSettings();
            await page.getByRole('button', { name: provider, exact: true }).click();
            await page.getByLabel('Key label').fill(label);
            await page.getByLabel('API key').fill(key);
            if (eu) await page.getByRole('button', { name: /Use EU endpoint/ }).click();
            await page.getByRole('button', { name: 'Save key' }).click();
            await expect(page.getByRole('button', { name: `Use key ${label}` })).toBeVisible();
            await ui.closeSettings();
        },
        async useProvider(provider) {
            await ui.openSettings();
            await page.getByRole('button', { name: provider, exact: true }).click();
            await ui.closeSettings();
        },
        async newChat() { await page.getByTitle('New Chat').click(); },
        async pickModel(search, name) {
            await combo().click();
            await combo().fill(search);
            await page.getByText(name, { exact: true }).first().click();
            await expect(combo()).toHaveValue(name);
        },
        combo,
        async send(text) {
            await page.getByRole('textbox', { name: /Ask/ }).fill(text);
            await page.getByRole('button', { name: 'Send' }).click();
        },
        // Files are parsed asynchronously; the chip appears once the attachment is ready to send.
        async attach(path) {
            const chips = page.getByText(path.split('/').pop(), { exact: true });
            const before = await chips.count();
            await page.locator('input[type=file]').setInputFiles(path);
            await expect(chips).toHaveCount(before + 1);
        },
    };
    return ui;
}
