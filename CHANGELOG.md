# Changelog

All notable changes to Tacit will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.3.1] - 2026-12-26

### Fixed

- **Panel blocked after an update at browser startup** - The panel waits at most 3 seconds for the background worker, then reads the history status itself. Without this limit, Send stayed disabled until the next browser restart when Chromium did not deliver messages to the updated worker

## [1.3.0] - 2026-12-26

### Added

- **Firefox version** - Tacit runs in the sidebar of Firefox 153 or later, with the same features as in Chrome. `npm run build:firefox` builds it from the same source
- **Optional history encryption** - Encrypt conversation titles, messages, metadata, and attachments locally with automatic unlocking. Migration resumes in the background after interruption. The progress ring becomes a shield only after verification and legacy-value cleanup. Drafts and saved instructions remain outside its scope; the installation key does not protect against browser-profile recovery.
- **Brave Search** - Local models can use Brave as their web search provider. Select Brave in the local search settings and save a Brave Search API key. The key is stored encrypted, and search requests go directly to Brave.
- **LM Studio web search through MCP** - Optional setting for LM Studio 0.4.0 or newer. When enabled, web-search messages go to LM Studio's native chat endpoint (`/api/v1/chat`) with an MCP search server you name (an mcp.json server such as `mcp/my-search`, or a remote MCP URL). Tool calls are shown under the reply. If the endpoint is not available, Tacit falls back to the built-in Google, SerpApi or Serper search

- **Reasoning level** - A brain icon beside the model picker sets how much the selected model reasons, for OpenRouter, OpenAI, Anthropic and Google. It lists only the levels that the model accepts, and Default leaves the provider's setting. The choice is saved per model
- **New chat shortcut** - `Cmd+Shift+O` on a Mac, or `Ctrl+Shift+O` elsewhere, opens a new chat while the sidebar has the focus
- **Range filters in the model picker** - Sliders with a lower and an upper limit for input price, output price, context size and release month

### Changed

- **Favorites always on top** - The model picker lists favorites above the other models, also for local models. The "Favorites first" switch is removed
- **Price filter for every cloud provider** - The price filter and the sort by price are available for OpenAI, Anthropic and Google when prices are known
- **Extension name** - The extension is now named "Tacit – Private AI Sidebar for Local & Cloud Models" (previously "Tacit: Privacy-First AI Sidebar (OpenRouter, Local, OpenAI, Claude, Gemini)")
- **Model catalog refresh** - The model catalog refresh workflow now runs every 8 hours instead of weekly on Mondays

### Fixed

- **Reasoning shown in Google replies** - Replies from Gemma and other Google models no longer start with the model's reasoning
- **Blank image replies from Google** - Images generated with a Google key are displayed, and the next message can ask for a change. A Google reply without content is now reported as an error with its reason
- **Cost of Google images** - The cost of an image generated with a Google key uses the price of image tokens. It was shown about 16 times too low for Nano Banana 2 Lite
- **Messages after a generated image** - The image goes back to OpenRouter, OpenAI and Anthropic as an image. It was sent as text, about 174,000 tokens, which some models refused
- **Web search in edited messages** - An edited message follows the web search button. It was always sent without web search
- **Code blocks wider than the message** - A code block without a language scrolls inside the bubble
- **Local models refused by Ollama** - Requests to `localhost` and `127.0.0.1` no longer carry the extension's `Origin` header, so Ollama answers without the `OLLAMA_ORIGINS` setting. The rule only applies to requests sent by the extension
- **Local models missing when the server starts after the panel** - Opening the model picker requests the list again when it is missing. A failed request is now named as such, with a Retry button, instead of "No models found"
- **Empty replies from local models with web search** - The request now declares the search tool. LM Studio dropped the model's search call without this declaration, and the panel showed a blank message. A local reply without text is now reported as an error
- **History kept when the panel closes while it opens** - The panel no longer writes its settings before it has read the saved ones. In Firefox, closing the sidebar in that instant replaced the saved history and API keys with the defaults. A saved value that cannot be read is left in place, and the panel shows the error with a Retry button
- **History buttons in a narrow panel** - The close and delete buttons stay visible when the panel is narrower than 256 px
- **Attachments sent too early** - Send stays disabled while an attached file or page is being read, so a message sent during that time no longer goes out without it

### Dependencies

- React 18 to 19, Vite 6 to 8 with `@vitejs/plugin-react` 6, Vitest 3 to 5, jsdom 25 to 31, Tailwind CSS 3 to 4, Zustand 4 to 5, lucide-react 0.577 to 1.88, pdfjs-dist 4.5 to 6.5
- Tailwind CSS 4 is configured in `src/index.css` through `@tailwindcss/postcss`; `tailwind.config.js`, `src/theme/colors.js` and autoprefixer are removed
- `npm audit` reports 0 vulnerabilities

## [1.2.2] - 2026-10-06

### Added

- **Multiple API keys per provider** - Each key has a label; OpenRouter keys can have their own endpoint, for example the EU endpoint. The active key is chosen in Settings or in the model picker
- **Model picker filters** - Filter by input type, output type and vendor; models are grouped by release month and show input and output price per million tokens
- **Cost for all cloud providers** - OpenAI, Anthropic and Google replies show an estimated cost based on OpenRouter's public price list, which is downloaded without an API key. Models that OpenRouter does not list show no cost
- **Chat total** - The running cost of the current chat is shown below the input

### Fixed

- **OpenRouter EU endpoint** - `eu.openrouter.ai` is allowed by the extension's permissions and selectable in settings, for keys restricted to the EU data region
- **Custom endpoint scope** - A custom endpoint applies only to the key it is saved with; previously one shared field could route one provider's key to another provider's URL
- **Token counts** - OpenAI web search replies and Google replies report input and output tokens
- **Model list after a key change** - The model list is reloaded when switching between keys of the same length
- **Stop button with OpenAI web search** - Requests to the Responses API are now cancelled
- **Google model list** - All pages are fetched (previously limited to the first 50 models)
- **Extension icon** - Uses the square 128px asset
- **Generated images with streaming** - Images from OpenRouter image models are no longer dropped when the reply is streamed

### Changed

- **Model metadata from provider APIs** - Model lists, categories, sort order and image support come from each provider's `/models` response instead of hardcoded model families. OpenAI lists are sorted newest first by the API's creation date and no longer hide chat models outside the old `gpt`/`o1` naming (such as `chat-latest`); non-chat models (audio, realtime, embeddings, image generation) are excluded by type
- **Image attachments** - Blocked only when the provider reports the model as text-only
- **Image generation detection** - Uses the output types the provider reports for the model, and the model name only when none are reported
- **Custom endpoints** - New OpenRouter keys can have their own endpoint. New OpenAI keys use `https://api.openai.com/v1`; an OpenAI custom endpoint saved in an earlier version stays on the migrated key and can still be edited

### Development

- **Weekly model catalog refresh** - A scheduled GitHub Actions workflow fetches each cloud provider's model list, updates the test fixtures, and opens a pull request when they change

### Dependencies

- Vite 5 to 6, Vitest 2 to 3, postcss 8.5.16, autoprefixer 10.5.2, dotenv 17.4.2
- Remaining `npm audit` findings are in development dependencies only (@vitest/mocker, braces, postcss-selector-parser, source-map-js, tinypool); production dependencies report 0 vulnerabilities

## [1.2.1] - 2026-03-28

### Dependencies

- Bump `lucide-react` from 0.436.0 to 0.577.0
- Bump `postcss` from 8.5.6 to 8.5.8
- Bump `autoprefixer` from 10.4.23 to 10.4.27
- Bump `dotenv` from 17.2.3 to 17.3.1

## [1.2.0] - 2026-01-31

### Added

- **Fuzzy History Search** - Search across session titles and message content with case-insensitive fuzzy matching
- **Skeleton Loader** - Left-to-right shimmer animation during loading with image variant for image models
- **Collapsible Messages** - Messages over 100 characters can be collapsed/expanded with hover buttons
- **Cost Color Coding** - Visual pricing tiers (green→red) for OpenRouter model costs
- **Stop Button** - Cancel in-progress requests with proper server-side stream cancellation
- **Edit & Regenerate** - Edit user messages and regenerate responses from that point
- **Larger Font** - Increased message font size from 13px to 15px for better readability

### Fixed

- **Stream Cancellation Billing** - OpenRouter requests now use streaming, enabling proper cancellation that stops billing

## [1.1.0] - 2026-01-31

### Added

- **Saved Prompts Shortcuts** - Save frequently used prompts and quickly insert them using the `/` command
  - Bookmark icon on user messages to save as prompt
  - Type `/` in chat to open prompt picker
  - Filter, navigate with arrow keys, select with Enter
  - Prompts persist locally using encrypted storage

## [1.0.2] - 2026-01-24

### Performance

- **Remove double encryption from storage adapter** - API keys are already encrypted at the application layer. The storage adapter was redundantly encrypting the entire state on every change, causing 30+ encryption calls during provider switching.

- **Add in-memory caching for model lists** - Model lists now cache for 5 minutes, keyed by provider + baseUrl + apiKey indicator. This fixes the ~1s lag when switching providers by returning cached results instead of making network requests on every provider change.

- **Optimize encryption utility** - CryptoKey is now cached in memory after first load, preventing repeated expensive calls to `chrome.storage.local.get` and `crypto.subtle.importKey` that were causing UI lag (high INP) when switching providers or loading chat history.

### Testing

- **Add performance test suite** - New `src/test/performance.test.jsx` with 12 tests measuring provider switching, model selection, encryption performance (cold/warm cache), and combined workflow tests. Configurable thresholds for regression detection.

### Dependencies

- Bump `@testing-library/react` from 16.3.1 to 16.3.2

## [1.0.1] - 2026-01-18

Initial public release with web search feature.

