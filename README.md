<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.png">
  <img src="assets/hero-light.png" alt="Copyx turns any article into clean Markdown" width="100%">
</picture>

<p align="center">
  <a href="https://github.com/rawqubit/copyx/actions/workflows/test.yml"><img src="https://github.com/rawqubit/copyx/actions/workflows/test.yml/badge.svg" alt="tests"></a>
  <img src="https://img.shields.io/badge/Chrome-109%2B-175cd3?logo=googlechrome&logoColor=white" alt="Chrome 109+">
  <img src="https://img.shields.io/badge/Manifest-V3-175cd3" alt="Manifest V3">
  <img src="https://img.shields.io/badge/tracking-none-067647" alt="No tracking">
  <img src="https://img.shields.io/badge/license-MIT-067647" alt="MIT license">
</p>

Copyx copies the page you are reading as **Markdown**: the story, its structure, and its images, on your clipboard. One click, no account, no server, nothing to build.

Paste it into Notion, Obsidian, a ticket, an email, or a file. The headings, lists, quotes, code, tables, and pictures come along.

## Why you'll want it

- **The article, not the page.** Readability strips the nav, ads, share bars, cookie banners, and comments before anything is copied.
- **Images survive the paste.** Pictures are embedded in the copy itself, so they still show up in a note or a ticket even when the original site later blocks hotlinking.
- **Structure is kept.** Headings stay headings, lists stay lists, tables stay tables, and code fences get a fence long enough for their own backticks.
- **It works on PDFs too.** Flip one switch and the same click pulls the text out of a PDF, up to 150 pages.
- **It stays on your machine.** No analytics, no account, no upload. The only network requests are for the images and PDFs the copy itself needs.

## See it

Click the Copyx icon on a page:

<p align="center">
  <img src="assets/copied.png" alt="An article page with the Copyx toast reading Copied" width="100%">
  <br>
  <em>The badge flashes green and the page confirms the copy.</em>
</p>

Paste anywhere:

<p align="center">
  <img src="assets/note.png" alt="The copied article pasted into a notes app as Markdown" width="520">
  <br>
  <em>The pasted note: same title, text, list, quote, and image, with no page furniture.</em>
</p>

## Install

Copyx needs **Chrome 109+**. It is not on the Chrome Web Store, so it loads unpacked, which takes about a minute:

1. Clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the repository folder, the one holding `manifest.json`.
4. Pin Copyx to the toolbar.

There is no build step and nothing to install. After editing anything under `src/` or `vendor/`, press the reload arrow on the Copyx card in `chrome://extensions`.

To copy local HTML and PDF files, open Copyx's **Details** page in `chrome://extensions` and enable **Allow access to file URLs**.

## Use

**Articles.** Click the Copyx icon. A green **OK** badge and a **Copied** toast mean it worked. Paste anywhere.

**PDFs.** PDF mode is off by default, since a PDF page has no article to read. Turn it on from either place:

- Right-click the Copyx icon and check **Copy PDFs**.
- Open the options page and use the **Copy PDFs** switch.

<p align="center">
  <img src="assets/options.png" alt="The Copyx options page in light and dark themes" width="720">
</p>

With PDF mode on, click the icon on a PDF. Copyx fetches the file, reads up to 150 pages with pdf.js, and copies the text with the document title (from the PDF metadata, or the file name) as a Markdown heading. Behind a login it usually still works, because Copyx retries the download with the browser's cookies. Normal articles copy exactly as before.

**Failures.** A red **!** badge and a changed tooltip mean the click did not copy, and the tooltip or toast says why: `Can't copy this page` for a page Chrome will not let an extension script (`chrome://` pages, the Web Store, other extensions), or `Couldn't read this PDF` for a file that could not be fetched or has no text layer.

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

The converter in `src/extract.js` produces this shape for a page like that one; the base64 image payload is shortened here. A real copy carries the picture's bytes, which is why the pasted note above still shows the photo.

<details>
<summary><b>Output format</b></summary>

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

</details>

## Privacy

Copyx has no server and no telemetry. Your clipboard contents never leave the machine, and the only thing it stores is the Copy PDFs switch. The network requests are only the ones the job needs: the images referenced by the article, and the PDF you asked it to read, both from the site that serves them. Local and private addresses are refused outright.

<details>
<summary><b>Permissions, and why each one is there</b></summary>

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

</details>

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

## Development

```bash
npm install
npm test
```

`npm test` runs the suite in `tests/` with Node's built-in test runner: 43 tests covering manifest shape, toolbar-click flow, badge behaviour, PDF dispatch and URL guards, Markdown conversion, image embedding, and a real PDF parsed by the vendored pdf.js. There is no lint step and no build step; the extension is the source tree. CI runs the same `npm ci && npm test` on every push to `main` and every pull request.

<details>
<summary><b>Repository map</b></summary>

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
| `assets/` | The images used by this README |
| `LICENSE` | MIT |

The vendored libraries are checked in on purpose, since a packed extension cannot fetch them at runtime. `pdfjs-dist` is pinned in `devDependencies` at the version that produced `vendor/pdfjs/` (4.10.38), so the provenance of that copy is visible in the lockfile.

</details>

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

Those two keep their own licenses. Copyx itself is released under the MIT license.
