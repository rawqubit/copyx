const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!doctype html><title>Page</title><body><article><p>Ignored</p></article></body>", {
  url: "https://news.example/story#top",
});

globalThis.document = dom.window.document;
globalThis.DOMParser = dom.window.DOMParser;
globalThis.Node = dom.window.Node;
globalThis.location = dom.window.location;
globalThis.NodeFilter = dom.window.NodeFilter;

const clipboard = {
  writes: [],
  fail: false,
  async writeText(text) {
    if (this.fail) throw new Error("clipboard blocked");
    this.writes.push(text);
  },
};
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  writable: true,
  value: { clipboard },
});

globalThis.__article = null;
globalThis.__articleThrow = false;
globalThis.Readability = class {
  parse() {
    if (globalThis.__articleThrow) throw new Error("parse failed");
    return globalThis.__article;
  }
};

const copiedCommands = [];
document.execCommand = (command) => {
  copiedCommands.push(command);
  return globalThis.__execCommandResult;
};
globalThis.__execCommandResult = true;

const { copyArticle } = require("../src/extract.js");

function toast() {
  return document.getElementById("copyx-toast");
}

test("copyArticle writes Markdown and shows Copied", async () => {
  clipboard.writes = [];
  clipboard.fail = false;
  globalThis.__articleThrow = false;
  globalThis.__article = {
    title: "Hello",
    content: "<p>One <a href=\"https://x.com\">link</a>.</p>",
  };

  await copyArticle();

  assert.deepEqual(clipboard.writes, [["# Hello", "", "One link.", "", "https://news.example/story"].join("\n")]);
  assert.equal(toast().textContent, "Copied");
  assert.equal(toast().getAttribute("role"), "status");
  assert.equal(toast().style.position, "fixed");
});

test("copyArticle leaves the clipboard alone when there is no article", async () => {
  clipboard.writes = [];
  globalThis.__article = null;
  globalThis.__articleThrow = false;

  await copyArticle();

  assert.deepEqual(clipboard.writes, []);
  assert.equal(toast().textContent, "Couldn't find an article on this page");
});

test("copyArticle reports a parse error without throwing", async () => {
  clipboard.writes = [];
  globalThis.__articleThrow = true;

  await assert.doesNotReject(copyArticle());
  assert.deepEqual(clipboard.writes, []);
  assert.equal(toast().textContent, "Couldn't find an article on this page");
});

test("copyArticle keeps a title-only article", async () => {
  clipboard.writes = [];
  clipboard.fail = false;
  globalThis.__articleThrow = false;
  globalThis.__article = { title: "Hello", content: "<p> </p>" };

  await copyArticle();

  assert.deepEqual(clipboard.writes, [["# Hello", "", "https://news.example/story"].join("\n")]);
  assert.equal(toast().textContent, "Copied");
});

test("copyArticle falls back to execCommand, then explains a hard failure", async () => {
  clipboard.writes = [];
  clipboard.fail = true;
  copiedCommands.length = 0;
  globalThis.__execCommandResult = true;
  globalThis.__articleThrow = false;
  globalThis.__article = { title: "Hello", content: "<p>Body</p>" };

  await copyArticle();
  assert.deepEqual(clipboard.writes, []);
  assert.deepEqual(copiedCommands, ["copy"]);
  assert.equal(toast().textContent, "Copied");
  assert.equal(document.querySelector("textarea"), null);

  copiedCommands.length = 0;
  globalThis.__execCommandResult = false;
  await copyArticle();
  assert.equal(toast().textContent, "Couldn't copy. Click the page and try again.");
});

test("copyArticle falls back when the clipboard never answers", async () => {
  const original = clipboard.writeText;
  clipboard.writeText = () => new Promise(() => {});
  copiedCommands.length = 0;
  globalThis.__execCommandResult = true;
  globalThis.__articleThrow = false;
  globalThis.__article = { title: "Hello", content: "<p>Body</p>" };
  const started = Date.now();
  try {
    await copyArticle();
  } finally {
    clipboard.writeText = original;
  }
  assert.ok(Date.now() - started < 1500);
  assert.deepEqual(copiedCommands, ["copy"]);
  assert.equal(toast().textContent, "Copied");
});

test("copyArticle embeds image bytes instead of remote image addresses", async () => {
  const data = "data:image/jpeg;base64,abc";
  const asked = [];
  globalThis.chrome = {
    runtime: {
      async sendMessage(message) {
        asked.push(message);
        return { "https://cdn.example/chart.png": data };
      },
    },
  };
  clipboard.writes = [];
  clipboard.fail = false;
  globalThis.__articleThrow = false;
  globalThis.__article = {
    title: "Hello",
    content: "<p><img alt=\"Chart\" src=\"https://cdn.example/chart.png\"></p>",
  };

  await copyArticle();

  assert.deepEqual(asked, [
    {
      type: "copyx-embed-images",
      urls: ["https://cdn.example/chart.png"],
      referrer: "https://news.example/story",
    },
  ]);
  assert.equal(clipboard.writes[0].includes("![Chart](data:image/jpeg;base64,abc)"), true);
  assert.equal(clipboard.writes[0].includes("https://cdn.example/chart.png"), false);
  assert.equal(toast().textContent, "Copied");
  delete globalThis.chrome;
});

test("copyArticle says when an image could not be embedded", async () => {
  globalThis.chrome = {
    runtime: {
      async sendMessage() {
        return {};
      },
    },
  };
  clipboard.writes = [];
  clipboard.fail = false;
  globalThis.__articleThrow = false;
  globalThis.__article = {
    title: "Hello",
    content: "<p><img alt=\"Chart\" src=\"https://cdn.example/chart.png\"></p>",
  };

  await copyArticle();

  assert.equal(clipboard.writes[0].includes("https://cdn.example/chart.png"), true);
  assert.equal(toast().textContent, "Copied, some images couldn't be included");
  delete globalThis.chrome;
});

test("a second copy replaces the toast, which then goes away", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  clipboard.fail = false;
  globalThis.__articleThrow = false;
  globalThis.__article = null;
  await copyArticle();
  globalThis.__article = { title: "Hello", content: "<p>Body</p>" };
  await copyArticle();

  assert.equal(document.querySelectorAll("#copyx-toast").length, 1);
  assert.equal(toast().textContent, "Copied");
  t.mock.timers.tick(2000);
  assert.equal(toast(), null);
});
