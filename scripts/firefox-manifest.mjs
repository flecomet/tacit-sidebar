// Derives the Firefox manifest from the Chrome one, so that version, site access and CSP have one source.
const CHROME_ONLY_PERMISSIONS = ['sidePanel', 'commands'];

export function toFirefoxManifest(manifest) {
    const { side_panel: sidePanel, background, commands, permissions, action, ...shared } = manifest;
    return {
        ...shared,
        // addons.mozilla.org rejects names over 45 characters.
        name: 'Tacit – Private AI Sidebar',
        permissions: permissions.filter(permission => !CHROME_ONLY_PERMISSIONS.includes(permission)),
        background: { scripts: [background.service_worker], type: background.type },
        sidebar_action: {
            default_panel: sidePanel.default_path,
            default_title: 'Tacit',
            default_icon: action.default_icon,
        },
        // Firefox puts new buttons in the extensions menu unless an area is given.
        action: { ...action, default_area: 'navbar' },
        commands: { _execute_sidebar_action: commands._execute_action },
        browser_specific_settings: {
            gecko: {
                // The ID is permanent once the add-on is published.
                id: 'tacit-sidebar@flecomet.github.io',
                strict_min_version: '153.0',
                data_collection_permissions: {
                    required: ['personalCommunications', 'websiteContent', 'browsingActivity', 'searchTerms', 'authenticationInfo'],
                },
            },
        },
    };
}
