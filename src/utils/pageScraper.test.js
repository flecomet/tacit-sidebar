import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { scrapePage } from './pageScraper';

describe('pageScraper', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('should query the active tab and execute a script', async () => {
        const mockTab = { id: 123, title: 'Test Page', url: 'https://example.com' };
        chrome.tabs.query.mockResolvedValue([mockTab]);
        chrome.scripting.executeScript.mockResolvedValue([{ result: 'Scraped text content' }]);

        const result = await scrapePage();

        expect(chrome.tabs.query).toHaveBeenCalledWith({ active: true, currentWindow: true });
        expect(chrome.scripting.executeScript).toHaveBeenCalledWith({
            target: { tabId: 123 },
            func: expect.any(Function),
        });

        expect(result.type).toBe('text');
        expect(result.name).toBe('Page Context: Test Page');
        expect(result.content).toContain('<page_content>');
        expect(result.content).toContain('Source: https://example.com');
        expect(result.content).toContain('Scraped text content');
    });

    it('should throw error if no active tab is found', async () => {
        chrome.tabs.query.mockResolvedValue([]);

        await expect(scrapePage()).rejects.toThrow('No active tab found');
    });

    it('should throw error if scripting fails', async () => {
        chrome.tabs.query.mockResolvedValue([{ id: 123 }]);
        chrome.scripting.executeScript.mockRejectedValue(new Error('Scripting error'));

        await expect(scrapePage()).rejects.toThrow('Scripting error');
    });

    it('points to the extensions page of any browser when permissions are out of date', async () => {
        chrome.tabs.query.mockResolvedValue([{ id: 123 }]);
        chrome.scripting.executeScript.mockRejectedValue(new Error('The extension manifest must request permission to access this host.'));

        await expect(scrapePage()).rejects.toThrow("Permission error: please reload Tacit from your browser's extensions page.");
    });

    it('asks for no site access in Chrome', async () => {
        chrome.permissions = { request: vi.fn() };
        chrome.tabs.query.mockResolvedValue([{ id: 123 }]);
        chrome.scripting.executeScript.mockResolvedValue([{ result: 'text' }]);

        await scrapePage();

        expect(chrome.permissions.request).not.toHaveBeenCalled();
        delete chrome.permissions;
    });

    describe('in Firefox, where the user can revoke site access', () => {
        beforeEach(() => {
            chrome.sidebarAction = {};
            chrome.permissions = { request: vi.fn() };
            chrome.tabs.query.mockResolvedValue([{ id: 123, title: 'Test Page' }]);
            chrome.scripting.executeScript.mockResolvedValue([{ result: 'Scraped text content' }]);
        });

        afterEach(() => {
            delete chrome.sidebarAction;
            delete chrome.permissions;
        });

        it('requests site access while the click is still being handled, then reads the page', async () => {
            chrome.permissions.request.mockResolvedValue(true);

            const reading = scrapePage();
            // Checked before any await, because Firefox refuses a request made after one.
            expect(chrome.permissions.request).toHaveBeenCalledWith({ origins: ['<all_urls>'] });

            expect((await reading).content).toContain('Scraped text content');
        });

        it('treats the empty answer for a built-in page as a missing permission', async () => {
            chrome.permissions.request.mockResolvedValue(true);
            chrome.scripting.executeScript.mockResolvedValue([undefined]);

            await expect(scrapePage()).rejects.toThrow('Missing host permission for the tab');
        });

        it('explains a refusal and reads nothing', async () => {
            chrome.permissions.request.mockResolvedValue(false);

            await expect(scrapePage()).rejects.toThrow('Tacit needs access to websites to read this page. Click the button again and choose Allow.');
            expect(chrome.scripting.executeScript).not.toHaveBeenCalled();
        });
    });
});
