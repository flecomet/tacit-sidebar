import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toFirefoxManifest } from './firefox-manifest.mjs';

const chromeManifest = () => JSON.parse(readFileSync(join(import.meta.dirname, '../public/manifest.json'), 'utf8'));

describe('toFirefoxManifest', () => {
    it('replaces the Chrome side panel, shortcut and service worker', () => {
        const manifest = toFirefoxManifest(chromeManifest());

        expect(manifest).not.toHaveProperty('side_panel');
        expect(manifest.sidebar_action).toEqual({
            default_panel: 'src/sidepanel/index.html',
            default_title: 'Tacit',
            default_icon: 'favicon128.png',
        });
        expect(manifest.commands).toEqual({ _execute_sidebar_action: chromeManifest().commands._execute_action });
        expect(manifest.background).toEqual({ scripts: ['assets/background.js'], type: 'module' });
        expect(manifest.action).toEqual({ ...chromeManifest().action, default_area: 'navbar' });
    });

    it('drops the permissions that Firefox does not know', () => {
        expect(toFirefoxManifest(chromeManifest()).permissions).toEqual([
            'storage', 'activeTab', 'scripting', 'unlimitedStorage', 'alarms', 'declarativeNetRequest',
        ]);
    });

    it('identifies the add-on and declares the data it sends', () => {
        const manifest = toFirefoxManifest(chromeManifest());

        // Mozilla's validator rejects names over 45 characters.
        expect(manifest.name).toBe('Tacit – Private AI Sidebar');
        expect(manifest.name.length).toBeLessThanOrEqual(45);
        expect(manifest.browser_specific_settings).toEqual({
            gecko: {
                id: 'tacit-sidebar@flecomet.github.io',
                strict_min_version: '153.0',
                data_collection_permissions: {
                    required: ['personalCommunications', 'websiteContent', 'browsingActivity', 'searchTerms', 'authenticationInfo'],
                },
            },
        });
    });

    it('keeps every other key and leaves its argument unchanged', () => {
        const source = chromeManifest();
        const manifest = toFirefoxManifest(source);

        for (const key of ['manifest_version', 'version', 'description', 'host_permissions', 'icons', 'content_security_policy', 'web_accessible_resources']) {
            expect(manifest[key], key).toEqual(source[key]);
        }
        expect(source).toEqual(chromeManifest());
    });
});
