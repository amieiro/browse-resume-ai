# addons.mozilla.org listing

`npm run sign:firefox` sends the listing's name, summary, description, categories, homepage,
support link and licence from [`amo-metadata.json`](amo-metadata.json). The rest is filled once in
the developer hub, on the add-on's **Edit Product Page**.

## Images

Use the files `npm run store-assets` writes in `.output/store`:

- **Screenshots:** `screenshot-1.png` … `screenshot-5.png` (1280×800).
- **Icon:** AMO takes the icon from the add-on itself; nothing to upload.

## Privacy policy

Under **Edit Product Page → Privacy Policy**, paste the text of [`PRIVACY.md`](../PRIVACY.md), or
the link to it: https://github.com/amieiro/browse-resume-ai/blob/main/PRIVACY.md

## Technical details

- **Required add-ons / notes for reviewers:** the add-on needs a local component (native messaging
  host) for Claude Code, Codex and Ollama, installed from the GitHub release with one command; with
  an API key it works without it. The build is bundled with WXT and Vite; the sources zip uploaded
  with each version rebuilds it with `npm ci && npx wxt build -b firefox`.
- **Data collection:** website content (the page text, sent to the provider the user picks) and
  authentication information (an API key the user saves, sent only to its provider), as declared
  in the manifest.
