# Privacy policy

Browse Resume AI is a browser extension for Chrome and Firefox that summarizes the page, PDF or
YouTube video in the current tab with an AI model the user chooses. This policy covers the
extension and its local component (the native messaging host installed on the user's computer).

Last updated: 3 December 2026 (Chrome's built-in model).

## What is read

- The extension reads a page only when the user asks for a summary: a click on its icon, its
  keyboard shortcut or its right-click menu, or **Summarize again** on a site the user allowed with
  **Allow reading &lt;site&gt;**. It never reads pages in the background.
- From that page it reads the article text (at most 100,000 characters), the title and the
  address, or the selected text, the PDF text or the video transcript.

## Where it goes

- That text goes to the local component on the user's computer, and from there to the AI provider
  the user picked, under the user's own account: Anthropic (through Claude Code), OpenAI (through
  Codex) or Ollama (a model running on the user's computer, where nothing leaves the computer).
- With an API key, the text goes straight from the browser to the API the user picked, with that
  key: Anthropic, OpenAI, or the OpenAI-compatible address the user entered (such as OpenRouter or
  a server on the user's computer).
- With Chrome's built-in model (Gemini Nano, run by Chrome on the user's computer), the text never
  leaves the computer.
- Each provider handles it under its own privacy policy.
- Nothing is sent to the developer of the extension or to anyone else. The extension has no
  server, no analytics, no advertising and no tracking.
- Once a day, the extension downloads LiteLLM's public list of API prices from GitHub, to estimate
  the cost of a summary. Nothing about the user or their pages is sent with it.

## What is stored

- The settings and the history of summaries (with the page titles, addresses, questions and
  answers) are kept in the extension's storage on the user's computer only. The history can be
  turned off or cleared at any time in the settings.
- API keys the user saves are kept in the extension's storage on the user's computer only, not
  encrypted, and are sent only to the provider they belong to. The user can remove them in the
  settings at any time.
- The last summary of each tab is kept in memory for the browser session and cleared when the tab
  closes.
- Summaries made in a private (incognito) window are never added to the history.
- The local component runs the AI tools without saving sessions, in a temporary folder that is
  deleted after each request.

## What is not done

- The data is not sold or transferred to third parties, other than the AI provider the user
  chose, for the summary the user asked for.
- It is not used for any purpose other than the summary, nor to determine creditworthiness or for
  lending.

## Contact

Questions and reports: [GitHub issues](https://github.com/amieiro/browse-resume-ai/issues).
