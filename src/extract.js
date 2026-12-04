(function () {
const SKIPPED = new Set([
  "script",
  "style",
  "noscript",
  "svg",
  "canvas",
  "iframe",
  "button",
  "input",
  "textarea",
  "select",
  "video",
  "audio",
  "source",
  "object",
  "embed",
  "link",
  "meta",
]);

function normalizeText(text) {
  return text
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

let articleBaseUrl = "";

const LAZY_SRC_ATTRS = [
  "data-large-file",
  "data-orig-file",
  "data-src",
  "data-original",
  "data-lazy-src",
  "data-original-src",
  "data-hi-res-src",
  "data-image-src",
  "data-actualsrc",
];

function isPlaceholderSrc(url) {
  const value = String(url || "").trim();
  if (!value) return true;
  // Tiny data URIs and inline SVG masks are spacers. A real inline photo is a long image file.
  if (value.startsWith("data:")) {
    if (!value.startsWith("data:image/") || value.startsWith("data:image/svg")) return true;
    return value.length < 200;
  }
  if (/(?:^|[/?=])(?:placeholder|spacer|blank|transparent|1x1|pixel|lazy[-_.]?load)(?:[./?&#_]|$)/i.test(value)) {
    return true;
  }
  return /(?:[?&](?:w|width|h|height)=(?:[1-9]|[1-4]\d|50))(?:&|$)/i.test(value);
}

function hintedWidth(url) {
  const query = /(?:[?&](?:w|width)=(\d+))/i.exec(url);
  if (query) return Number(query[1]);
  const file = /[-_](\d{2,4})x(\d{2,4})(?:[.@_-]|$)/i.exec(String(url).split("?")[0]);
  return file ? Number(file[1]) : 0;
}

function srcsetCandidate(value) {
  let bestUrl = "";
  let bestScore = -1;
  let bestWidth = 0;
  for (const part of String(value || "").split(",")) {
    const bits = part.trim().split(/\s+/);
    const url = bits[0];
    if (!url || url.startsWith("data:") || /^javascript:/i.test(url)) continue;
    const descriptor = bits[1] || "";
    let score = 1;
    let width = 0;
    if (/^\d+w$/i.test(descriptor)) {
      width = parseInt(descriptor, 10);
      score = width;
    } else if (/^\d+(?:\.\d+)?x$/i.test(descriptor)) {
      score = Math.round(parseFloat(descriptor) * 1000);
    }
    if (score >= bestScore) {
      bestScore = score;
      bestWidth = width;
      bestUrl = url;
    }
  }
  return bestUrl ? { url: bestUrl, score: bestScore, width: bestWidth } : null;
}

function lazySource(img) {
  for (const attr of LAZY_SRC_ATTRS) {
    const value = (img.getAttribute(attr) || "").trim();
    if (value && !value.startsWith("data:") && !/^javascript:/i.test(value)) return value;
  }
  return "";
}

function bestSrcset(img) {
  const found = [];
  const add = (value) => {
    const candidate = srcsetCandidate(value);
    if (candidate) found.push(candidate);
  };
  add(img.getAttribute("srcset"));
  add(img.getAttribute("data-srcset"));
  const parent = img.parentElement;
  if (parent && parent.tagName && parent.tagName.toLowerCase() === "picture") {
    for (const child of parent.children) {
      if (!child.tagName || child.tagName.toLowerCase() !== "source") continue;
      add(child.getAttribute("srcset"));
      add(child.getAttribute("data-srcset"));
    }
  }
  found.sort((a, b) => b.score - a.score);
  return found[0] || null;
}

function imageSource(img) {
  const loaded = (img.getAttribute("data-copyx-loaded") || "").trim();
  if (loaded && !loaded.startsWith("data:") && !/^javascript:/i.test(loaded) && !isPlaceholderSrc(loaded)) {
    return loaded;
  }
  const src = (img.getAttribute("src") || "").trim();
  const lazy = lazySource(img);
  const bestSet = bestSrcset(img);
  const srcMissing = !src || isPlaceholderSrc(src);
  const markedLazy = `${img.getAttribute("class") || ""}`.toLowerCase().includes("lazy");
  if (srcMissing) {
    if (lazy) return lazy;
    if (bestSet) return bestSet.url;
    return "";
  }
  if (bestSet && bestSet.width >= 400 && hintedWidth(src) > 0 && bestSet.width >= hintedWidth(src) + 100) {
    return bestSet.url;
  }
  if (lazy && markedLazy && lazy !== src) return lazy;
  return src;
}

function markdownImage(img) {
  const raw = imageSource(img);
  if (!raw || /^javascript:/i.test(raw)) return "";
  let src = raw;
  try {
    src = new URL(raw, articleBaseUrl || undefined).toString();
  } catch {
    // A relative address stays as written when the page URL cannot resolve it.
  }
  if (/^javascript:/i.test(src)) return "";
  const alt = (img.getAttribute("alt") || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\\/g, "\\\\")
    .replace(/[\[\]]/g, "\\$&");
  const destination = /[\s()]/.test(src) ? `<${src}>` : src;
  return `![${alt}](${destination})`;
}

const IMAGE_MARKDOWN = /!\[((?:\\.|[^\]])*)\]\((<[^>\n]+>|[^)\s]+)\)/g;

function imageDestination(destination) {
  return destination.startsWith("<") ? destination.slice(1, -1) : destination;
}

function collectImageUrls(markdown) {
  const urls = [];
  const seen = new Set();
  for (const match of String(markdown || "").matchAll(IMAGE_MARKDOWN)) {
    const url = imageDestination(match[2]);
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
  }
  return urls;
}

function applyImageData(markdown, images) {
  if (!images) return markdown;
  return String(markdown || "").replace(IMAGE_MARKDOWN, (full, alt, destination) => {
    const url = imageDestination(destination);
    const data = images[url];
    if (typeof data !== "string" || !data.startsWith("data:image/")) return full;
    return `![${alt}](${data})`;
  });
}

function takeImageData(images, fetched) {
  if (!fetched || typeof fetched !== "object") return;
  for (const [url, data] of Object.entries(fetched)) {
    if (typeof data === "string" && data.startsWith("data:image/")) images[url] = data;
  }
}

function pageCanDecodeImages() {
  try {
    if (typeof document === "undefined" || typeof document.createElement !== "function") return false;
    const canvas = document.createElement("canvas");
    if (!canvas || typeof canvas.getContext !== "function") return false;
    // The extension's isolated world has the browser's canvas. Test pages do not.
    if (!/\[native code\]/.test(Function.prototype.toString.call(canvas.getContext))) return false;
    return Boolean(canvas.getContext("2d"));
  } catch {
    return false;
  }
}

function fitPageEdge(width, height) {
  const edge = Math.max(width, height);
  if (edge <= 1024) return { width, height };
  const scale = 1024 / edge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function drawElementToDataUrl(source, width, height) {
  const size = fitPageEdge(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(source, 0, 0, size.width, size.height);
  return canvas.toDataURL("image/jpeg", 0.82);
}

function dataUrlFromDisplayedImage(url) {
  if (!pageCanDecodeImages() || !document.images) return null;
  for (const img of document.images) {
    const current = img.currentSrc || "";
    const src = img.src || "";
    if (current !== url && src !== url) continue;
    const width = img.naturalWidth || 0;
    const height = img.naturalHeight || 0;
    if (width < 8 || height < 8) return null;
    try {
      const data = drawElementToDataUrl(img, width, height);
      if (typeof data === "string" && data.startsWith("data:image/")) return data;
    } catch {
      return null;
    }
  }
  return null;
}

function pageTimeout(promise, ms) {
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

function sniffPageImage(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[8] === 0x57) {
    return "image/webp";
  }
  return "";
}

async function imageTypeOfBlob(blob) {
  const header = (blob.type || "").split(";")[0].trim().toLowerCase();
  if (header.startsWith("image/")) return header;
  try {
    const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    return sniffPageImage(bytes);
  } catch {
    return "";
  }
}

function readBlobAsDataUrl(blob) {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        resolve(typeof result === "string" && result.startsWith("data:image/") ? result : null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    } catch {
      resolve(null);
    }
  });
}

async function decodeBlobInPage(blob) {
  const type = await imageTypeOfBlob(blob);
  if (!type) return null;
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        if (bitmap.width < 8 && bitmap.height < 8) return null;
        const data = drawElementToDataUrl(bitmap, bitmap.width, bitmap.height);
        if (typeof data === "string" && data.startsWith("data:image/")) return data;
      } finally {
        if (typeof bitmap.close === "function") bitmap.close();
      }
    } catch {
      // The file can still be copied when the page cannot draw it.
    }
  }
  if (blob.size > 4 * 1024 * 1024) return null;
  const header = (blob.type || "").split(";")[0].trim().toLowerCase();
  const typed = header === type ? blob : new Blob([await blob.arrayBuffer()], { type });
  return readBlobAsDataUrl(typed);
}

async function embedFromPage(url, referrer) {
  if (typeof fetch !== "function") return null;
  const attempts = [];
  if (referrer) {
    attempts.push({ credentials: "omit", referrer, referrerPolicy: "no-referrer-when-downgrade" });
    attempts.push({ credentials: "include", referrer, referrerPolicy: "no-referrer-when-downgrade" });
  }
  attempts.push({ credentials: "omit" });
  for (const options of attempts) {
    try {
      const response = await pageTimeout(fetch(url, options), 10000);
      if (!response || !response.ok) continue;
      if (response.url && !isPublicHttpUrl(response.url)) continue;
      const blob = await response.blob();
      if (!blob || blob.size === 0 || blob.size > 8 * 1024 * 1024) continue;
      const data = await decodeBlobInPage(blob);
      if (data && data.startsWith("data:image/")) return data;
    } catch {
      // Try the next way of requesting this picture.
    }
  }
  return null;
}

async function embedArticleImages(markdown) {
  const urls = collectImageUrls(markdown);
  if (!urls.length) return { markdown, missed: 0 };
  const images = {};
  for (const url of urls) {
    const displayed = dataUrlFromDisplayedImage(url);
    if (displayed) images[url] = displayed;
  }
  let pending = urls.filter((url) => !images[url]);
  const runtime = globalThis.chrome && globalThis.chrome.runtime;
  const referrer = stripHash(typeof location !== "undefined" && location.href ? location.href : "");
  if (pending.length && runtime && typeof runtime.sendMessage === "function") {
    try {
      const fetched = await runtime.sendMessage({ type: "copyx-embed-images", urls: pending, referrer });
      takeImageData(images, fetched);
    } catch {
      for (const url of pending) {
        try {
          const one = await runtime.sendMessage({ type: "copyx-embed-images", urls: [url], referrer });
          takeImageData(images, one);
        } catch {
          // This picture stays a link unless the page itself can read it.
        }
      }
    }
  }
  pending = urls.filter((url) => !images[url]);
  if (pending.length && pageCanDecodeImages()) {
    await Promise.all(
      pending.map(async (url) => {
        const data = await embedFromPage(url, referrer);
        if (data) images[url] = data;
      })
    );
  }
  const next = applyImageData(markdown, images);
  return { markdown: next, missed: collectImageUrls(next).length };
}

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
  }
  if (host.includes(":")) {
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return false;
  }
  return true;
}

function prepareArticleDocument() {
  const clone = document.cloneNode(true);
  try {
    const live = [...(document.images || [])];
    const cloned = [...(clone.images || [])];
    const count = Math.min(live.length, cloned.length);
    for (let index = 0; index < count; index++) {
      const loaded = live[index].currentSrc || "";
      const width = live[index].naturalWidth || 0;
      const height = live[index].naturalHeight || 0;
      if (!loaded || loaded.startsWith("data:") || loaded.startsWith("blob:")) continue;
      if (width < 8 || height < 8 || isPlaceholderSrc(loaded)) continue;
      cloned[index].setAttribute("data-copyx-loaded", loaded);
      cloned[index].setAttribute("src", loaded);
    }
  } catch {
    // Extraction still uses the clone when the page hides its images.
  }
  return clone;
}

function stripHash(url) {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return String(url).split("#")[0];
  }
}

function inlineText(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue;
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const tag = node.tagName.toLowerCase();
  if (tag === "img") return markdownImage(node);
  if (SKIPPED.has(tag)) return "";
  if (tag === "br") return "\n";
  let text = "";
  for (const child of node.childNodes) text += inlineText(child);
  return text;
}

function blocksFrom(parent) {
  const blocks = [];
  let inline = [];

  function flush() {
    const text = normalizeText(inline.join(""));
    inline = [];
    if (text) blocks.push(text);
  }

  for (const node of parent.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      inline.push(node.nodeValue);
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = node.tagName.toLowerCase();
    if (SKIPPED.has(tag)) continue;
    if (tag === "br") {
      inline.push("\n");
      continue;
    }
    if (isBlock(tag)) {
      flush();
      blocks.push(...renderBlock(node));
    } else {
      inline.push(inlineText(node));
    }
  }

  flush();
  return blocks;
}

function isBlock(tag) {
  return (
    /^h[1-6]$/.test(tag) ||
    tag === "p" ||
    tag === "div" ||
    tag === "section" ||
    tag === "article" ||
    tag === "main" ||
    tag === "header" ||
    tag === "footer" ||
    tag === "figure" ||
    tag === "figcaption" ||
    tag === "blockquote" ||
    tag === "pre" ||
    tag === "ul" ||
    tag === "ol" ||
    tag === "li" ||
    tag === "table" ||
    tag === "dl" ||
    tag === "dt" ||
    tag === "dd" ||
    tag === "address" ||
    tag === "aside" ||
    tag === "nav" ||
    tag === "form"
  );
}

function renderBlock(element) {
  const tag = element.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) return renderHeading(element);
  if (tag === "ul" || tag === "ol") return renderList(element);
  if (tag === "blockquote") return renderQuote(element);
  if (tag === "pre") return renderPre(element);
  if (tag === "table") return renderTable(element);
  if (tag === "p" || tag === "figcaption" || tag === "dt" || tag === "dd" || tag === "address") {
    return renderParagraph(element);
  }
  return blocksFrom(element);
}

function renderHeading(element) {
  const text = normalizeText(inlineText(element));
  if (!text) return [];
  const level = Number(element.tagName[1]);
  return [`${"#".repeat(level)} ${text}`];
}

function renderParagraph(element) {
  const text = normalizeText(inlineText(element));
  return text ? [text] : [];
}

function renderQuote(element) {
  const inner = blocksFrom(element);
  if (!inner.length) return [];
  const quoted = inner
    .join("\n\n")
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
  return [quoted];
}

function renderPre(element) {
  const text = element.textContent.replace(/\n$/, "");
  if (!text.trim()) return [];
  return [fence(text)];
}

function fence(code) {
  let size = 3;
  for (const match of code.match(/`+/g) || []) {
    if (match.length >= size) size = match.length + 1;
  }
  const ticks = "`".repeat(size);
  return `${ticks}\n${code}\n${ticks}`;
}

function renderList(list) {
  const ordered = list.tagName === "OL";
  let index = Number(list.getAttribute("start"));
  if (!Number.isFinite(index) || index < 1) index = 1;
  const lines = [];

  for (const child of list.children) {
    if (child.tagName !== "LI") continue;
    const marker = ordered ? `${index}. ` : "- ";
    index += 1;
    const { lead, rest } = renderListItem(child);
    if (!lead && rest.length === 0) continue;
    const leadLines = (lead || "").split("\n");
    lines.push(marker + leadLines[0]);
    const prefix = " ".repeat(marker.length);
    for (const extra of leadLines.slice(1)) lines.push(prefix + extra);
    for (const block of rest) {
      for (const line of block.split("\n")) lines.push(prefix + line);
    }
  }

  return lines.length ? [lines.join("\n")] : [];
}

function renderListItem(item) {
  const nested = [...item.children].filter((element) => element.tagName === "UL" || element.tagName === "OL");
  const clone = item.cloneNode(true);
  for (const element of [...clone.children]) {
    if (element.tagName === "UL" || element.tagName === "OL") element.remove();
  }
  const blocks = blocksFrom(clone);
  const rest = blocks.slice(1);
  for (const list of nested) {
    const rendered = renderList(list);
    if (rendered[0]) rest.push(rendered[0]);
  }
  return { lead: blocks[0] || "", rest };
}

function renderTable(table) {
  const rows = tableRows(table).map((row) =>
    [...row.children]
      .filter((cell) => cell.tagName === "TD" || cell.tagName === "TH")
      .map((cell) => normalizeText(inlineText(cell)).replace(/\|/g, "\\|").replace(/\n/g, " "))
  ).filter((row) => row.some((cell) => cell));

  if (!rows.length) return [];
  const width = Math.max(...rows.map((row) => row.length));
  const pad = (row) => {
    const cells = row.slice();
    while (cells.length < width) cells.push("");
    return `| ${cells.join(" | ")} |`;
  };
  const lines = [pad(rows[0]), `| ${Array(width).fill("---").join(" | ")} |`, ...rows.slice(1).map(pad)];
  return [lines.join("\n")];
}

function tableRows(table) {
  const rows = [];
  function walk(parent) {
    for (const child of parent.children) {
      if (child.tagName === "TR") rows.push(child);
      else if (child.tagName === "THEAD" || child.tagName === "TBODY" || child.tagName === "TFOOT") walk(child);
    }
  }
  walk(table);
  return rows;
}

function formatArticle({ title, contentHtml, url }) {
  articleBaseUrl = stripHash(url || "");
  const cleanTitle = normalizeText(title || "");
  const doc = new DOMParser().parseFromString(contentHtml || "", "text/html");
  let blocks = blocksFrom(doc.body);
  if (cleanTitle && blocks.length && blocks[0].replace(/^#{1,6} /, "") === cleanTitle) {
    blocks = blocks.slice(1);
  }
  blocks = blocks.filter(Boolean);
  if (!cleanTitle && blocks.length === 0) return null;

  const parts = [];
  if (cleanTitle) parts.push(`# ${cleanTitle}`);
  if (blocks.length) parts.push(blocks.join("\n\n"));
  const pageUrl = stripHash(url || "");
  if (pageUrl) parts.push(pageUrl);
  return parts.join("\n\n");
}

function showToast(message) {
  document.getElementById("copyx-toast")?.remove();
  clearTimeout(showToast.timer);
  const el = document.createElement("div");
  el.id = "copyx-toast";
  el.setAttribute("role", "status");
  const success = message.startsWith("Copied");
  el.style.cssText = [
    "position:fixed",
    "z-index:2147483647",
    "right:24px",
    "bottom:24px",
    "max-width:320px",
    "display:flex",
    "align-items:center",
    "gap:10px",
    "padding:11px 16px 11px 12px",
    "border-radius:10px",
    "background:#101828",
    "color:#f9fafb",
    "font:13.5px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif",
    "letter-spacing:.1px",
    "box-shadow:0 12px 32px rgba(16,24,40,.28),0 2px 6px rgba(16,24,40,.16)",
    "border:1px solid rgba(255,255,255,.08)",
  ].join(";");
  el.append(toastIcon(success), document.createTextNode(message));
  document.documentElement.appendChild(el);
  animateToast(el);
  showToast.timer = setTimeout(() => el.remove(), 2000);
  if (typeof showToast.timer.unref === "function") showToast.timer.unref();
}

// A status glyph drawn with elements, so the toast text stays exactly the message.
function toastIcon(success) {
  const icon = document.createElement("span");
  icon.setAttribute("aria-hidden", "true");
  icon.style.cssText = [
    "width:18px",
    "height:18px",
    "flex:none",
    "border-radius:50%",
    "position:relative",
    `background:${success ? "#12b76a" : "#f79009"}`,
  ].join(";");
  const marks = success
    ? ["left:5px;top:3px;width:5px;height:9px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)"]
    : ["left:8px;top:4px;width:2px;height:7px;background:#fff", "left:8px;top:12px;width:2px;height:2px;background:#fff"];
  for (const mark of marks) {
    const part = document.createElement("span");
    part.style.cssText = `position:absolute;${mark}`;
    icon.appendChild(part);
  }
  return icon;
}

function animateToast(el) {
  if (typeof el.animate !== "function") return;
  let reduced = false;
  try {
    reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    reduced = false;
  }
  if (reduced) return;
  el.animate(
    [
      { opacity: 0, transform: "translateY(6px)" },
      { opacity: 1, transform: "translateY(0)", offset: 0.08 },
      { opacity: 1, offset: 0.82 },
      { opacity: 0, offset: 1 },
    ],
    { duration: 2000, easing: "ease-out" }
  );
}

async function writeClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("clipboard timeout")), 1000);
        if (typeof timer.unref === "function") timer.unref();
      });
      try {
        await Promise.race([navigator.clipboard.writeText(text), timeout]);
        return true;
      } finally {
        clearTimeout(timer);
      }
    }
  } catch {
    // The page can reject or stall the async clipboard even when the extension may copy.
  }

  let area;
  try {
    area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.documentElement.appendChild(area);
    area.focus();
    area.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area?.remove();
  }
}

async function copyArticle() {
  try {
    const article = new Readability(prepareArticleDocument()).parse();
    if (!article) {
      showToast("Couldn't find an article on this page");
      return;
    }
    const markdown = formatArticle({
      title: article.title || document.title || "",
      contentHtml: article.content || "",
      url: location.href,
    });
    if (!markdown) {
      showToast("Couldn't find an article on this page");
      return;
    }
    const prepared = await embedArticleImages(markdown);
    const copied = await writeClipboard(prepared.markdown);
    if (!copied) {
      showToast("Couldn't copy. Click the page and try again.");
      return;
    }
    showToast(prepared.missed ? "Copied, some images couldn't be included" : "Copied");
  } catch {
    showToast("Couldn't find an article on this page");
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { formatArticle, copyArticle, collectImageUrls, applyImageData };
  return;
}
return copyArticle();
})();
