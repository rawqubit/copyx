# Copyx

A Chrome extension that turns the page you are reading into Markdown on your clipboard.

Click the toolbar icon on any article and Copyx pulls the story out of the page with Mozilla's Readability, converts it to Markdown, embeds the images as data URIs, and copies the whole thing. Turn on PDF mode and the same click extracts the text of a PDF instead.

No build step, no bundler, no account, no server.

[![tests](https://github.com/rawqubit/copyx/actions/workflows/test.yml/badge.svg)](https://github.com/rawqubit/copyx/actions/workflows/test.yml)

## What it does

- Copies the article body, not the chrome around it, and drops nav, ads, share bars, and comment sections.
- Keeps structure: headings, nested lists, blockquotes, code fences, and tables survive as Markdown.
- Embeds images directly, so a paste into Notion, Obsidian, or a ticket keeps the pictures. Pages that block hotlinking usually still work because Copyx tries the page's own credentials and can re-encode an image the browser has already drawn.
- Adds the page URL, without the `#fragment`, at the end so the copy is traceable.
- Reads PDFs on request, through pdf.js, using the same Markdown shape.

## Example

Given an article page, the clipboard ends up with:

````markdown
# Why the harbor reopens in March

The harbor has been closed since November, when the winter storm dropped a foot of gravel across the north pier. Crews expect to finish dredging by the first week of March.

## What changed

- Dredging of the north channel
- New mooring lines along pier two
- A second survey boat on weekends

> We planned for spring, and spring is what we got.

![Crews clearing the north pier](data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ…)

Crews clearing the north pier in January.

## Departures

| Route | First sailing |
| --- | --- |
| Island ferry | March 3 |
| Cargo | March 9 |

```
dredge --pier north --depth 4m --open "2026-03-03"
```

Bookings reopen a week before the first sailing.

https://theledger.example/harbor-reopens
````

That is the shape of a real copy: the converter in `src/extract.js` produces this text for a page like that one, and the image line holds the picture's bytes once embedding finishes. The data URI is shortened here.

## Install

Copyx needs Chrome 109 or newer, because the PDF path uses the offscreen API. It is not on the Chrome Web Store, so it loads unpacked:

1. Clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the repository folder, the one holding `manifest.json`.
4. Pin Copyx to the toolbar.

There is nothing to install and nothing to compile. After editing anything under `src/` or `vendor/`, press the reload arrow on the Copyx card in `chrome://extensions`.

To copy local HTML and PDF files, open Copyx's **Details** page in `chrome://extensions` and enable **Allow access to file URLs**. Chrome will not let the extension script a `file://` page otherwise.

## Use

**Articles.** Click the Copyx icon. The badge flashes a green **OK** and a small toast in the corner says **Copied**. Paste anywhere.

**PDFs.** PDF mode is off by default, because a PDF page has no article to read. Turn it on in either place:

- Right-click the Copyx icon and check **Copy PDFs**.
- Open the extension's options page and use the **Copy PDFs** switch.

With PDF mode on, click the icon on a PDF. Copyx fetches the file, pulls the text out of up to 150 pages, and copies it with the document title (from the PDF metadata, or the file name) as a Markdown heading. A PDF behind a login usually still works, since Copyx retries the download with the browser's cookies. With the switch off, a normal article copies exactly as before.

**Failures.** A red **!** badge and a changed tooltip mean the click did not copy, and the tooltip or toast says why: `Can't copy this page` for a page Chrome will not let an extension script (`chrome://` pages, the Web Store, other extensions), or `Couldn't read this PDF` for a file that could not be fetched or has no text layer.

## Output format

| Page element | Markdown |
| --- | --- |
| Article title | `#` heading, skipped when the body already opens with it |
| `h1`–`h6` | `#`–`######` |
| Paragraphs, `figure` captions | Paragraphs separated by a blank line |
| `ul` / `ol` | `-` / `1.` lists, indented by nesting depth |
| `blockquote` | `>` lines |
| `pre` | Fenced code block, fence lengthened when the code contains backticks |
| `table` | Pipe table with a header separator |
| `img` | `![alt](…)`, resolved against the page URL, with `srcset`, `picture` sources, and `data-*` lazy sources taken into account |
| Page URL | Last line, `#fragment` removed |

Links and emphasis are flattened to their text: the output carries structure, not inline formatting.

## How it works

Copyx uses three contexts, which is why the same small helpers appear in more than one file. The service worker cannot touch the page or the clipboard. A content script only exists on pages Chrome lets the extension script, which leaves out the PDF viewer. The offscreen document is the context that can parse and copy without a window.

```mermaid
flowchart LR
  click[Toolbar click] --> sw[background.js<br/>service worker]
  sw -->|article| cs[extract.js<br/>content script]
  cs -->|Readability| md[Markdown]
  md -->|image URLs| sw
  sw -->|fetch and encode| cs
  cs -->|clipboard + toast| done[Copied]
  sw -->|PDF URL| off[offscreen.html<br/>pdf.js]
  off -->|text| clip[Clipboard]
```

**Article path.** The service worker checks the tab, probes whether Readability is already loaded on that page, injects `vendor/Readability.js` if it is not, then injects `src/extract.js`. The content script parses the page, walks the result into Markdown, asks the service worker to download and re-encode the images it found, and writes the clipboard. Every image request goes through one attempt set: the article URL as referrer, then the same with the page's credentials, then a plain request with none.

**PDF path.** The service worker hands the URL to the offscreen document, which re-fetches the file, verifies the response is really a PDF, reads the pages with pdf.js, formats the text, and copies it. That document is why the manifest asks for `offscreen` and allows `wasm-unsafe-eval`.

**Guards.** Every fetch path refuses non-public addresses, so a page cannot use Copyx to reach `localhost`, a router, or a link-local metadata endpoint. Downloads are capped: 30 MB per PDF, 8 MB per image, 40 images per article. Images are scaled to a 1024 px longest edge and re-encoded as JPEG, or as PNG when the source was PNG or GIF, which keeps the clipboard payload sane.

## Permissions

| Permission | Why Copyx needs it |
| --- | --- |
| `activeTab` | Read the page you clicked on, without standing access to browsing history |
| `scripting` | Inject Readability and the extractor into that page |
| `clipboardWrite` | Put the Markdown on your clipboard |
| `storage` | Remember the Copy PDFs switch |
| `contextMenus` | The right-click toggle on the toolbar icon |
| `offscreen` | Run the PDF reader and clipboard writer in a document with no window |
| `host_permissions` (`http`, `https`) | Fetch article images and PDFs from the sites that serve them |

The host permissions are broad because image and PDF hosts rarely match the page host. They are used for fetching only; pages are read through the click that grants `activeTab`.

## Privacy

Copyx has no server and no telemetry. Your clipboard contents never leave the machine, and the only thing it stores is the Copy PDFs switch. The network requests are only the ones the job needs: the images referenced by the article, and the PDF you asked it to read, both from the site that serves them. Local and private addresses are refused outright.

## Development

```bash
npm install
npm test
```

`npm test` runs the suite in `tests/` with Node's built-in test runner: 43 tests covering manifest shape, toolbar-click flow, badge behaviour, PDF dispatch and URL guards, Markdown conversion, image embedding, and a real PDF parsed by the vendored pdf.js. There is no lint step and no build step; the extension is the source tree. CI runs the same `npm ci && npm test` on every push to `main` and every pull request.

| Path | Role |
| --- | --- |
| `manifest.json` | MV3 manifest: permissions, service worker, action, options page |
| `src/background.js` | Service worker: toolbar click, badge and tooltip, PDF dispatch, image download and re-encoding |
| `src/extract.js` | Content script: Readability, DOM-to-Markdown walk, image coordination, clipboard, toast |
| `src/offscreen.html`, `src/offscreen.js` | Offscreen document: PDF fetch, pdf.js text extraction, clipboard |
| `src/pdf-text.js` | Pure PDF helpers (title, per-page text, URL checks), shared by the offscreen document and the tests |
| `src/options.html`, `src/options.js` | Options page: the Copy PDFs switch |
| `vendor/Readability.js` | Mozilla Readability, injected into pages on demand |
| `vendor/pdfjs/` | pdf.js build, worker, and character maps |
| `tests/` | Node test suite, with jsdom standing in for the page |

The vendored libraries are checked in on purpose, since a packed extension cannot fetch them at runtime. `pdfjs-dist` is pinned in `devDependencies` at the version that produced `vendor/pdfjs/` (4.10.38), so the provenance of that copy is visible in the lockfile.

## Limits

- **Article extraction is heuristic.** Readability needs something that looks like a story. Single-page apps that render late, paywalled stubs, forums, and dashboards may come back empty or partial.
- **Links and emphasis are dropped.** The Markdown keeps block structure and images, not `<a>` targets or bold and italic runs.
- **PDF mode only triggers on `.pdf` URLs.** A viewer page that wraps a PDF in its own interface, or a download endpoint without the extension in the path, is not detected.
- **Scanned PDFs are not OCRed.** With no text layer there is nothing to copy, and Copyx reports that it could not read the file.
- **Big articles make big clipboard entries.** Embedded images make a long paste; a page with 40 photos produces a multi-megabyte entry that some editors will truncate.
- **Chrome only.** The extension uses the MV3 offscreen API and Chrome's action badge, and is not built or tested for Firefox or Safari.

## Credits

Copyx vendors two Mozilla libraries, both Apache-2.0:

- [Readability.js](https://github.com/mozilla/readability), used to find and isolate the article.
- [pdf.js](https://github.com/mozilla/pdf.js) 4.10.38, used to read PDF text.

Those two keep their own licenses. The rest of the repository has no declared license yet.
