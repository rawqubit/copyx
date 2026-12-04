const test = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");

const { formatPdfText, pageTextFromItems, isPdfUrl, canFetchPdf, looksLikePdf } = require("../src/pdf-text.js");

test("pdf text keeps the title, page text, and a hash-less address", () => {
  const markdown = formatPdfText({
    title: "Quarterly notes",
    pages: [pageTextFromItems([
      { str: "Hello", transform: [1, 0, 0, 1, 0, 100] },
      { str: " ", transform: [1, 0, 0, 1, 20, 100] },
      { str: "PDF", transform: [1, 0, 0, 1, 24, 100] },
      { str: "Next line", transform: [1, 0, 0, 1, 0, 80] },
    ])],
    url: "https://cdn.example/notes.pdf#page=3",
  });
  assert.equal(
    markdown,
    ["# Quarterly notes", "", "Hello PDF\nNext line", "", "https://cdn.example/notes.pdf"].join("\n")
  );
});

test("pdf text is empty when the document has no words", () => {
  assert.equal(formatPdfText({ title: "Scan", pages: [" "], url: "https://cdn.example/scan.pdf" }), null);
});

test("pdf addresses are recognized and private files are refused", () => {
  assert.equal(isPdfUrl("https://cdn.example/files/Paper.PDF?download=1"), true);
  assert.equal(isPdfUrl("https://cdn.example/story"), false);
  assert.equal(canFetchPdf("https://cdn.example/files/paper.pdf"), true);
  assert.equal(canFetchPdf("http://127.0.0.1/secret.pdf"), false);
  assert.equal(canFetchPdf("file:///Users/me/notes.pdf"), true);
  assert.equal(looksLikePdf(new Uint8Array([0x25, 0x50, 0x44, 0x46])), true);
  assert.equal(looksLikePdf(new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c])), false);
});

function simplePdf(text) {
  const stream = `BT /F1 24 Tf 72 120 Td (${text}) Tj ET\n`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (let index = 1; index < offsets.length; index += 1) {
    body += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Uint8Array(Buffer.from(body));
}

test("pdf.js reads the words from a simple document", async () => {
  const { getDocument, GlobalWorkerOptions } = await import("../vendor/pdfjs/pdf.min.mjs");
  GlobalWorkerOptions.workerSrc = pathToFileURL(`${__dirname}/../vendor/pdfjs/pdf.worker.min.mjs`).href;
  const doc = await getDocument({ data: simplePdf("Hello PDF"), useSystemFonts: true }).promise;
  try {
    const page = await doc.getPage(1);
    const content = await page.getTextContent();
    const markdown = formatPdfText({
      title: "",
      pages: [pageTextFromItems(content.items)],
      url: "file:///Users/me/Hello_PDF.pdf",
    });
    assert.match(markdown, /Hello PDF/);
    assert.match(markdown, /^# Hello PDF/);
    assert.match(markdown, /file:\/\/\/Users\/me\/Hello_PDF\.pdf$/);
  } finally {
    await doc.destroy();
  }
});
