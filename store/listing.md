# Chrome Web Store listing

What to paste in each field of the Chrome Web Store developer dashboard. The files to upload are
built by `npm run store-assets`, in `.output/store`.

## Package

Upload `browse-resume-ai-chrome-store.zip`. It is the Chrome build without the `key` field: the
store refuses it on a new item and assigns its own ID. Once the draft exists, the item's ID is in
the dashboard; the local component must allow it (native-host/install.sh and install.ps1), or the
store version cannot reach it.

## Store listing

**Name** (from the manifest): Browse Resume AI

**Summary** (up to 132 characters, from the manifest's description):
see `extDescription` in `public/_locales/en/messages.json` (now 89 characters).

**Category:** Productivity → Tools

**Language:** English (the extension itself is in 201 languages)

**Description:**

```text
Summarize the article, PDF or YouTube video in the current tab with one click, using the AI subscription you already pay for: Claude (through Claude Code), ChatGPT (through Codex) or a local model with Ollama. No API keys and no extra cost per summary.

What it does
• Summaries in three lengths, in your language or any of 201 languages, in styles such as simple, formal, critical or figures and data, or your own.
• Ask questions about the page under the summary.
• Summarize only the text you select, from the right-click menu.
• Reads PDFs, YouTube transcripts and discussion threads (Hacker News, Reddit, Lobsters, Discourse) with their comments.
• A history of your summaries, searchable, kept only on your computer.
• Shows the tokens each summary used and what it would cost at API prices.
• Export to Markdown, a .md file or Obsidian.
• Side panel or popup, light and dark themes.

Ways to summarize
• Free, on your computer: Chrome's built-in model (Gemini Nano), downloaded once by Chrome. Nothing to install and nothing leaves your computer. For summaries in English, Spanish, Japanese, German and French.
• With your subscription: the extension talks to your Claude Code or Codex installation (or Ollama) through a small local component installed on your computer with one command (macOS, Linux and Windows). It is needed because Claude and ChatGPT subscriptions can only be used through their own command-line tools. Setup: https://github.com/amieiro/browse-resume-ai#install
• With an API key: paste a key from Anthropic or OpenAI, or the address of any OpenAI-compatible API (OpenRouter, Gemini, Mistral, Groq, LM Studio), and summarize right away, paying the provider per use. Nothing else to install.

Privacy
The page text goes only to the provider you choose (through the local component, or straight to the API with your key), under your own account. API keys stay on your computer and go only to their provider. No server, no analytics, no tracking. The history stays on your computer, and private windows are never recorded.

Open source (GPL-2.0-or-later): https://github.com/amieiro/browse-resume-ai
```

**Graphic assets:** `icon-128.png` (store icon), `screenshot-1.png` … `screenshot-5.png`
(1280×800), `promo-small.png` (small promo tile, 440×280).

**Official URL / homepage:** https://github.com/amieiro/browse-resume-ai

**Support URL:** https://github.com/amieiro/browse-resume-ai/issues

## Privacy practices

**Single purpose:**

```text
Summarize the page, PDF or video in the current tab, and answer questions about it, with an AI model the user chooses.
```

**Permission justifications:**

| Permission | Justification |
|---|---|
| activeTab | Read the page the user asked to summarize, only after a click on the icon, the shortcut or the context menu. |
| scripting | Run the article extractor (Mozilla Readability) in that tab, to get the text to summarize. |
| storage | Save the user's settings, the history of summaries on their computer, and each tab's last summary for the session. |
| sidePanel | Show the summary in Chrome's side panel next to the page. |
| nativeMessaging | Send the page text to the local component installed by the user, which runs Claude Code, Codex or Ollama on their computer with their own subscription. |
| offscreen | Read PDF files with pdf.js in an offscreen document, since a service worker cannot run pdf.js. |
| contextMenus | Add "Summarize the selection" and "Summarize the page" to the right-click menu. |
| Host permissions (optional) | Never asked at install. Asked when the user clicks "Allow reading <site>" after following a link, so "Summarize again" can read the other pages of that one site; and when the user saves an API key, for that API's address only (api.anthropic.com, api.openai.com or the compatible address the user entered), so the extension can call it. |

**Remote code:** No, I am not using remote code. All scripts are in the package.

**Data usage:** tick **Website content** and **Authentication information** (the API key the user
saves, sent only to its provider). Then certify the three statements: the data is not
sold to third parties, not used or transferred for purposes unrelated to the single purpose, and
not used to determine creditworthiness or for lending.

**Privacy policy URL:** https://github.com/amieiro/browse-resume-ai/blob/main/PRIVACY.md

## Distribution

**Visibility:** Public, or Unlisted to try it first (installable from its link, not searchable).
**Regions:** all.
