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

**Summary** (up to 132 characters): the manifest's description, `extDescription` in
`public/_locales/<locale>/messages.json`, generated from `summary` in `store/listing/<locale>.json`.

**Category:** Productivity → Tools

**Language:** English, the default. The dashboard offers every language the package has in
`_locales`; for each one, paste `description` from `store/listing/<locale>.json` (the name and
summary come from the package).

**Description:** `description` in [`listing/en.json`](listing/en.json).

### Translations

`store/listing/en.json` is the source. Each other `store/listing/<locale>.json` (the 51 Chrome Web
Store languages and Galician) records the hash of the English text it was translated from.

1. Change the English summary or description in `store/listing/en.json`.
2. `npm run store-locales` lists the translations now out of date (the tests fail until they are
   updated).
3. Translate those, then `node scripts/store-locales.mjs --stamp <locale…>` marks them and writes
   the manifest strings in `public/_locales`.
4. In the dashboard, paste the new description in each of those languages: `npm run store-assets`
   also writes `.output/store/descriptions.html`, with a copy button for each language.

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
