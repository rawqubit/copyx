function cleanTitle(value) {
  const text = String(value || "")
    .replace(/\u0000/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text;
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

function pdfPath(url) {
  const parsed = new URL(url);
  let path = parsed.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the raw path when it is not percent-encoded.
  }
  return path;
}

function isPdfUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:" && parsed.protocol !== "file:") return false;
    return /\.pdf$/i.test(pdfPath(url));
  } catch {
    return false;
  }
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
    if (a > 255 || b > 255) return false;
  }
  if (host.includes(":")) {
    if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80")) return false;
  }
  return true;
}

function canFetchPdf(url) {
  if (typeof url !== "string" || !url) return false;
  if (url.startsWith("file:")) return isPdfUrl(url);
  return isPublicHttpUrl(url);
}

function looksLikePdf(bytes) {
  if (!bytes || bytes.length < 4) return false;
  const limit = Math.min(bytes.length, 1024);
  for (let index = 0; index <= limit - 4; index += 1) {
    if (bytes[index] === 0x25 && bytes[index + 1] === 0x50 && bytes[index + 2] === 0x44 && bytes[index + 3] === 0x46) {
      return true;
    }
  }
  return false;
}

function titleFromPdfUrl(url) {
  try {
    const name = pdfPath(url).split("/").pop() || "";
    return cleanTitle(name.replace(/\.pdf$/i, "").replace(/[-_]+/g, " "));
  } catch {
    return "";
  }
}

function pageTextFromItems(items) {
  const lines = [];
  let current = "";
  let lastY = null;
  for (const item of items || []) {
    const str = typeof item.str === "string" ? item.str : "";
    if (!str) continue;
    const y = item.transform ? Math.round(item.transform[5]) : null;
    if (lastY !== null && y !== null && Math.abs(lastY - y) > 2 && current.trim()) {
      lines.push(current.trim());
      current = "";
    }
    current += str;
    if (item.hasEOL) {
      if (current.trim()) lines.push(current.trim());
      current = "";
      lastY = null;
    } else {
      lastY = y;
    }
  }
  if (current.trim()) lines.push(current.trim());
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function formatPdfText({ title, pages, url }) {
  const body = (pages || []).map((page) => String(page || "").trim()).filter(Boolean);
  if (!body.length) return null;
  const heading = cleanTitle(title) || titleFromPdfUrl(url);
  const parts = [];
  if (heading) parts.push(`# ${heading}`);
  parts.push(body.join("\n\n"));
  const pageUrl = stripHash(url || "");
  if (pageUrl) parts.push(pageUrl);
  return parts.join("\n\n");
}

const CopyxPdf = {
  isPdfUrl,
  canFetchPdf,
  looksLikePdf,
  cleanTitle,
  titleFromPdfUrl,
  pageTextFromItems,
  formatPdfText,
};

globalThis.CopyxPdf = CopyxPdf;
if (typeof module !== "undefined" && module.exports) module.exports = CopyxPdf;
