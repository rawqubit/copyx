const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!doctype html><html><body></body></html>");
globalThis.DOMParser = dom.window.DOMParser;
globalThis.Node = dom.window.Node;

const { collectImageUrls, applyImageData } = require("../src/extract.js");

test("collectImageUrls lists each remote image once", () => {
  const markdown = [
    "![Harbor](https://cdn.example/a.jpg)",
    "![Harbor](https://cdn.example/a.jpg)",
    "![Spaced](<https://cdn.example/my photo.jpg>)",
    "![Already](data:image/png;base64,abcd)",
    "See https://cdn.example/not-an-image.jpg",
  ].join("\n\n");

  assert.deepEqual(collectImageUrls(markdown), [
    "https://cdn.example/a.jpg",
    "https://cdn.example/my photo.jpg",
  ]);
});

test("applyImageData swaps remote images for embedded data", () => {
  const markdown = "![Harbor](https://cdn.example/a.jpg)\n\n![Kept](https://cdn.example/b.jpg)";
  const next = applyImageData(markdown, {
    "https://cdn.example/a.jpg": "data:image/jpeg;base64,aaa",
  });
  assert.equal(next, "![Harbor](data:image/jpeg;base64,aaa)\n\n![Kept](https://cdn.example/b.jpg)");
});
