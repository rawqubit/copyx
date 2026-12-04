const tools = globalThis.CopyxPdf;

async function fetchPdfBytes(url) {
  const attempts = [{ credentials: "omit" }, { credentials: "include" }];
  for (const options of attempts) {
    try {
      const response = await fetch(url, options);
      if (!response || !response.ok) continue;
      if (response.url && !tools.canFetchPdf(response.url)) {
        await response.body?.cancel?.();
        continue;
      }
      const type = (response.headers.get("content-type") || "").toLowerCase();
      const namedPdf = tools.isPdfUrl(url) || tools.isPdfUrl(response.url || "");
      if (!namedPdf && !type.includes("pdf")) {
        await response.body?.cancel?.();
        continue;
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length || bytes.length > 30 * 1024 * 1024 || !tools.looksLikePdf(bytes)) continue;
      return bytes;
    } catch {
      // Try the next way of requesting this file.
    }
  }
  return null;
}

async function readPdf(bytes, url) {
  const pdfjs = await import(chrome.runtime.getURL("vendor/pdfjs/pdf.min.mjs"));
  pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("vendor/pdfjs/pdf.worker.min.mjs");
  const doc = await pdfjs.getDocument({
    data: bytes,
    cMapUrl: chrome.runtime.getURL("vendor/pdfjs/cmaps/"),
    cMapPacked: true,
    useSystemFonts: true,
  }).promise;
  try {
    let meta = null;
    try {
      meta = await doc.getMetadata();
    } catch {
      meta = null;
    }
    const title = tools.cleanTitle(meta && meta.info && meta.info.Title) || tools.titleFromPdfUrl(url);
    const pages = [];
    const count = Math.min(doc.numPages || 0, 150);
    for (let number = 1; number <= count; number += 1) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      const text = tools.pageTextFromItems(content.items);
      if (text) pages.push(text);
    }
    return tools.formatPdfText({ title, pages, url });
  } finally {
    await doc.destroy();
  }
}

async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.append(area);
      area.select();
      const copied = document.execCommand("copy");
      area.remove();
      return copied;
    } catch {
      return false;
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== "copyx-copy-pdf" || typeof message.url !== "string") return;
  if (sender && sender.id && sender.id !== chrome.runtime.id) return;
  (async () => {
    try {
      if (!tools.canFetchPdf(message.url)) {
        sendResponse({ ok: false });
        return;
      }
      const bytes = await fetchPdfBytes(message.url);
      if (!bytes) {
        sendResponse({ ok: false });
        return;
      }
      const markdown = await readPdf(bytes, message.url);
      if (!markdown) {
        sendResponse({ ok: false });
        return;
      }
      const copied = await writeClipboard(markdown);
      sendResponse(copied ? { ok: true } : { ok: false, reason: "clipboard" });
    } catch {
      sendResponse({ ok: false });
    }
  })();
  return true;
});
