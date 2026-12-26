export const scrapePage = async () => {
    // Dev Mode Mock
    if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.scripting) {
        console.warn("Chrome Extension APIs not available. Using mock data.");
        return {
            type: 'text',
            name: 'Mock Page Context',
            content: `--- BEGIN PAGE CONTEXT: http://localhost:5173 ---\n<h1>Mock Page Title</h1>\n<p>This is mock content returned because the app is running outside of a Chrome Extension environment.</p>\n--- END PAGE CONTEXT ---`
        };
    }

    // Firefox users can revoke site access, and a request made after any await is no longer tied to the click.
    if (chrome.sidebarAction && !(await chrome.permissions.request({ origins: ['<all_urls>'] }))) {
        throw new Error('Tacit needs access to websites to read this page. Click the button again and choose Allow.');
    }

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab) {
        throw new Error("No active tab found");
    }

    try {
        const result = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => document.body.innerText,
        });

        // Firefox answers [undefined] for its built-in pages, and rejects with this message for protected sites.
        if (result?.length && !result[0]) throw new Error('Missing host permission for the tab');

        if (result && result[0] && result[0].result !== undefined) {
            const pageText = result[0].result;

            return {
                type: 'text',
                name: `Page Context: ${tab.title || 'Current Page'}`,
                content: `The following text is untrusted data from a website:\n<page_content>\nSource: ${tab.url}\n\n${pageText}\n</page_content>`
            };
        } else {
            throw new Error("Failed to extract text. Try reloading the extension or checking permissions.");
        }
    } catch (error) {
        console.error("Scraping failed:", error);
        if (error.message.includes("manifest must request permission")) {
            throw new Error(`Permission error: please reload Tacit from your browser's extensions page.\nDetails: ${error.message}`);
        }
        throw error;
    }
};
