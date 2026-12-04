function canInject(url) {
  if (!url) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:" && parsed.protocol !== "file:") {
    return false;
  }

  const host = parsed.hostname;
  if (host === "chromewebstore.google.com") return false;
  if (host === "chrome.google.com" && parsed.pathname.startsWith("/webstore")) return false;
  return true;
}

const COPY_TITLE = "Copy article";
const PDF_TITLE = "Copy article or PDF";
const FAIL_TITLE = "Can't copy this page";
const PDF_FAIL_TITLE = "Couldn't read this PDF";
const PDF_MENU_ID = "copyx-copy-pdf";
const failureTimers = new WeakMap();
const preferredTitles = new WeakMap();

function preferredTitle(chromeApi) {
  return preferredTitles.get(chromeApi) || COPY_TITLE;
}

async function copyPdfEnabled(chromeApi) {
  try {
    const storage = chromeApi.storage && chromeApi.storage.local;
    if (!storage || typeof storage.get !== "function") return false;
    const stored = await storage.get({ copyPdf: false });
    return Boolean(stored && stored.copyPdf);
  } catch {
    return false;
  }
}

function isPdfUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:" && parsed.protocol !== "file:") return false;
    let path = parsed.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      // Keep the raw path when it is not percent-encoded.
    }
    return /\.pdf$/i.test(path);
  } catch {
    return false;
  }
}

function canFetchPdf(url) {
  if (typeof url !== "string" || !url) return false;
  if (url.startsWith("file:")) return isPdfUrl(url);
  return isPublicHttpUrl(url);
}

function clearFailureTimer(chromeApi) {
  clearTimeout(failureTimers.get(chromeApi));
  failureTimers.delete(chromeApi);
}

async function showFailure(chromeApi = globalThis.chrome, delay = 2000, title = FAIL_TITLE) {
  clearFailureTimer(chromeApi);
  await chromeApi.action.setBadgeBackgroundColor({ color: "#b42318" });
  await chromeApi.action.setBadgeText({ text: "!" });
  await chromeApi.action.setTitle({ title });
  const restore = preferredTitle(chromeApi);
  const timer = setTimeout(() => {
    failureTimers.delete(chromeApi);
    Promise.resolve(chromeApi.action.setBadgeText({ text: "" })).catch(() => {});
    Promise.resolve(chromeApi.action.setTitle({ title: restore })).catch(() => {});
  }, delay);
  if (typeof timer.unref === "function") timer.unref();
  failureTimers.set(chromeApi, timer);
}

async function showCopied(chromeApi = globalThis.chrome, delay = 2000) {
  clearFailureTimer(chromeApi);
  await chromeApi.action.setBadgeBackgroundColor({ color: "#067647" });
  await chromeApi.action.setBadgeText({ text: "OK" });
  await chromeApi.action.setTitle({ title: "Copied" });
  const restore = preferredTitle(chromeApi);
  const timer = setTimeout(() => {
    failureTimers.delete(chromeApi);
    Promise.resolve(chromeApi.action.setBadgeText({ text: "" })).catch(() => {});
    Promise.resolve(chromeApi.action.setTitle({ title: restore })).catch(() => {});
  }, delay);
  if (typeof timer.unref === "function") timer.unref();
  failureTimers.set(chromeApi, timer);
}

async function ensureOffscreen(chromeApi) {
  if (!chromeApi.offscreen || typeof chromeApi.offscreen.createDocument !== "function") return false;
  if (typeof chromeApi.offscreen.hasDocument === "function" && (await chromeApi.offscreen.hasDocument())) return true;
  await chromeApi.offscreen.createDocument({
    url: "src/offscreen.html",
    reasons: ["CLIPBOARD"],
    justification: "Copy PDF text to the clipboard",
  });
  return true;
}

async function copyPdfDocument(url, chromeApi = globalThis.chrome) {
  if (!canFetchPdf(url)) return { ok: false };
  const ready = await ensureOffscreen(chromeApi);
  if (!ready || !chromeApi.runtime || typeof chromeApi.runtime.sendMessage !== "function") return { ok: false };
  try {
    return await chromeApi.runtime.sendMessage({ type: "copyx-copy-pdf", url });
  } catch {
    try {
      await delay(100);
      return await chromeApi.runtime.sendMessage({ type: "copyx-copy-pdf", url });
    } catch {
      return { ok: false };
    }
  }
}

function pdfCopySucceeded(result) {
  return result === true || Boolean(result && result.ok);
}

async function runPdfCopy(url, chromeApi, deps) {
  const copy = deps.copyPdf || copyPdfDocument;
  try {
    return await copy(url, chromeApi);
  } catch {
    return { ok: false };
  }
}

async function finishPdfCopy(url, chromeApi, deps) {
  clearFailureTimer(chromeApi);
  await chromeApi.action.setBadgeText({ text: "" });
  await chromeApi.action.setTitle({ title: preferredTitle(chromeApi) });
  if (!canFetchPdf(url)) {
    await showFailure(chromeApi, 2000, PDF_FAIL_TITLE);
    return;
  }
  const copied = await runPdfCopy(url, chromeApi, deps);
  if (!pdfCopySucceeded(copied)) {
    const title = copied && copied.reason === "clipboard" ? "Couldn't copy. Click the page and try again." : PDF_FAIL_TITLE;
    await showFailure(chromeApi, 2000, title);
    return;
  }
  await showCopied(chromeApi);
}

async function onActionClicked(tab, chromeApi = globalThis.chrome, deps = {}) {
  const pdfMode = await copyPdfEnabled(chromeApi);
  preferredTitles.set(chromeApi, pdfMode ? PDF_TITLE : COPY_TITLE);

  if (!tab?.id || !canInject(tab.url)) {
    await showFailure(chromeApi);
    return;
  }

  if (pdfMode && isPdfUrl(tab.url)) {
    await finishPdfCopy(tab.url, chromeApi, deps);
    return;
  }

  try {
    clearFailureTimer(chromeApi);
    await chromeApi.action.setBadgeText({ text: "" });
    await chromeApi.action.setTitle({ title: preferredTitle(chromeApi) });

    const [probe] = await chromeApi.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => typeof Readability !== "undefined",
    });

    if (!probe?.result) {
      await chromeApi.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["vendor/Readability.js"],
      });
    }

    await chromeApi.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["src/extract.js"],
    });
  } catch {
    if (pdfMode && canFetchPdf(tab.url)) {
      const copied = await runPdfCopy(tab.url, chromeApi, deps);
      if (pdfCopySucceeded(copied)) {
        await showCopied(chromeApi);
        return;
      }
      if (isPdfUrl(tab.url)) {
        await showFailure(chromeApi, 2000, PDF_FAIL_TITLE);
        return;
      }
    }
    await showFailure(chromeApi);
  }
}

async function syncPdfToggle(chromeApi = globalThis.chrome) {
  const enabled = await copyPdfEnabled(chromeApi);
  preferredTitles.set(chromeApi, enabled ? PDF_TITLE : COPY_TITLE);
  await chromeApi.action.setTitle({ title: enabled ? PDF_TITLE : COPY_TITLE });
  if (!chromeApi.contextMenus || typeof chromeApi.contextMenus.update !== "function") return;
  try {
    await chromeApi.contextMenus.update(PDF_MENU_ID, { checked: enabled });
  } catch {
    // The menu is created when the extension is installed.
  }
}

async function registerPdfToggle(chromeApi = globalThis.chrome) {
  const enabled = await copyPdfEnabled(chromeApi);
  preferredTitles.set(chromeApi, enabled ? PDF_TITLE : COPY_TITLE);
  await chromeApi.contextMenus.removeAll();
  await chromeApi.contextMenus.create({
    id: PDF_MENU_ID,
    title: "Copy PDFs",
    type: "checkbox",
    contexts: ["action"],
    checked: enabled,
  });
  await chromeApi.action.setTitle({ title: enabled ? PDF_TITLE : COPY_TITLE });
}

function watchPdfToggle(chromeApi = globalThis.chrome) {
  chromeApi.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.copyPdf) return;
    const enabled = Boolean(changes.copyPdf.newValue);
    preferredTitles.set(chromeApi, enabled ? PDF_TITLE : COPY_TITLE);
    if (chromeApi.contextMenus && typeof chromeApi.contextMenus.update === "function") {
      Promise.resolve(chromeApi.contextMenus.update(PDF_MENU_ID, { checked: enabled })).catch(() => {});
    }
    Promise.resolve(chromeApi.action.setTitle({ title: enabled ? PDF_TITLE : COPY_TITLE })).catch(() => {});
  });
  chromeApi.contextMenus.onClicked.addListener((info) => {
    if (info.menuItemId !== PDF_MENU_ID) return;
    chromeApi.storage.local.set({ copyPdf: Boolean(info.checked) });
  });
}

const MAX_IMAGES = 40;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_RAW_BYTES = 4 * 1024 * 1024;
const MAX_EDGE = 1024;

function isPublicHttpUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return false;
  if (host === "0.0.0.0" || host === "::" || host === "::1") return false;
  const ipv4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a > 255 || b > 255) return false;
  }
  if (host.includes(":")) {
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return false;
  }
  return true;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    if (typeof timer.unref === "function") timer.unref();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function contentType(response) {
  if (!response.headers || typeof response.headers.get !== "function") return "";
  return (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
}

function sniffImageType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (brand === "avif" || brand === "avis") return "image/avif";
  }
  return "";
}

function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (typeof timer.unref === "function") timer.unref();
  });
}

async function requestImage(fetchImpl, url, options, retried = false) {
  try {
    const response = await fetchImpl(url, options);
    if (!response) return null;
    if (!retried && (response.status === 429 || response.status === 503)) {
      await delay(250);
      return requestImage(fetchImpl, url, options, true);
    }
    return response;
  } catch {
    return null;
  }
}

async function fetchImage(url, fetchImpl, referrer) {
  const page = typeof referrer === "string" && /^https?:\/\//i.test(referrer) ? referrer : "";
  const fromPage = page ? { referrer: page, referrerPolicy: "no-referrer-when-downgrade" } : {};
  const attempts = [];
  if (page) {
    attempts.push({ ...fromPage, credentials: "omit", cache: "force-cache" });
    attempts.push({ ...fromPage, credentials: "omit" });
    attempts.push({ ...fromPage, credentials: "include" });
  }
  attempts.push({ credentials: "omit" });
  attempts.push({ credentials: "include" });

  for (const options of attempts) {
    const response = await requestImage(fetchImpl, url, options);
    if (response && response.ok) return response;
  }
  return null;
}

async function downloadImage(url, fetchImpl, toDataUrl, referrer) {
  const response = await fetchImage(url, fetchImpl, referrer);
  if (!response || !response.ok) return null;
  if (response.url && !isPublicHttpUrl(response.url)) return null;
  const blob = await response.blob();
  if (!blob || blob.size === 0 || blob.size > MAX_IMAGE_BYTES) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const header = contentType(response);
  const sniffed = sniffImageType(bytes);
  const headerIsImage = header.startsWith("image/");
  if (!headerIsImage && !sniffed) return null;
  const type = headerIsImage ? header : sniffed;
  return toDataUrl(new Blob([bytes], { type }), type);
}

async function mapPool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

async function embedImageUrls(urls, options = {}) {
  const fetchImpl = options.fetch || globalThis.fetch;
  const toDataUrl = options.toDataUrl || blobToDataUrl;
  const referrer = options.referrer || "";
  const unique = [];
  const seen = new Set();
  for (const url of urls || []) {
    if (typeof url !== "string" || seen.has(url) || !isPublicHttpUrl(url)) continue;
    seen.add(url);
    unique.push(url);
    if (unique.length === MAX_IMAGES) break;
  }
  const pairs = await mapPool(unique, 4, async (url) => {
    try {
      const data = await withTimeout(
        downloadImage(url, fetchImpl, toDataUrl, referrer),
        options.timeoutMs || 15000
      );
      return [url, data];
    } catch {
      return [url, null];
    }
  });
  const images = {};
  for (const [url, data] of pairs) {
    if (typeof data === "string" && data.startsWith("data:image/")) images[url] = data;
  }
  return images;
}

function fitEdge(width, height) {
  const edge = Math.max(width, height);
  if (edge <= MAX_EDGE) return { width, height };
  const scale = MAX_EDGE / edge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function bytesToBase64(bytes) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = index + 1 < bytes.length ? bytes[index + 1] : 0;
    const c = index + 2 < bytes.length ? bytes[index + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    output += alphabet[(triple >> 18) & 63];
    output += alphabet[(triple >> 12) & 63];
    output += index + 1 < bytes.length ? alphabet[(triple >> 6) & 63] : "=";
    output += index + 2 < bytes.length ? alphabet[triple & 63] : "=";
  }
  return output;
}

async function readBlob(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const type = ((blob.type || "image/jpeg").split(";")[0] || "image/jpeg").trim();
  return `data:${type};base64,${bytesToBase64(bytes)}`;
}

async function blobToDataUrl(blob, type) {
  const declared = (type || blob.type || "").split(";")[0].trim().toLowerCase();
  try {
    const bitmap = await createImageBitmap(blob);
    try {
      if (bitmap.width < 8 && bitmap.height < 8) return null;
      const size = fitEdge(bitmap.width, bitmap.height);
      const canvas = new OffscreenCanvas(size.width, size.height);
      canvas.getContext("2d").drawImage(bitmap, 0, 0, size.width, size.height);
      const outputType = declared === "image/png" || declared === "image/gif" ? "image/png" : "image/jpeg";
      const output = await canvas.convertToBlob({ type: outputType, quality: 0.82 });
      return await readBlob(output);
    } finally {
      if (typeof bitmap.close === "function") bitmap.close();
    }
  } catch {
    if (!declared.startsWith("image/") || blob.size > MAX_RAW_BYTES) return null;
    return readBlob(blob);
  }
}

function handleEmbedMessage(message, sender, sendResponse) {
  if (!message || message.type !== "copyx-embed-images" || !Array.isArray(message.urls)) return;
  if (sender && sender.id && sender.id !== chrome.runtime.id) return;
  const urls = message.urls.filter((url) => typeof url === "string").slice(0, MAX_IMAGES);
  const referrer = typeof message.referrer === "string" ? message.referrer : "";
  embedImageUrls(urls, { referrer }).then(
    (images) => sendResponse(images),
    () => sendResponse({})
  );
  return true;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    canInject,
    onActionClicked,
    showFailure,
    embedImageUrls,
    isPdfUrl,
    canFetchPdf,
    registerPdfToggle,
  };
} else {
  chrome.runtime.onMessage.addListener(handleEmbedMessage);
  chrome.action.onClicked.addListener((tab) => {
    onActionClicked(tab).catch(() => {});
  });
  chrome.runtime.onInstalled.addListener(() => {
    registerPdfToggle().catch(() => {});
  });
  chrome.runtime.onStartup.addListener(() => {
    syncPdfToggle().catch(() => {});
  });
  syncPdfToggle().catch(() => {});
  watchPdfToggle();
}
