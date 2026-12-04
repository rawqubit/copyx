const test = require("node:test");
const assert = require("node:assert/strict");

const { onActionClicked, showFailure, registerPdfToggle } = require("../src/background.js");

function fakeChrome(options = {}) {
  const calls = [];
  let readabilityLoaded = options.readabilityLoaded ?? false;
  return {
    calls,
    action: {
      async setBadgeBackgroundColor(details) {
        calls.push(["badgeColor", details.color]);
      },
      async setBadgeText(details) {
        calls.push(["badge", details.text]);
      },
      async setTitle(details) {
        calls.push(["title", details.title]);
      },
    },
    scripting: {
      async executeScript(details) {
        const label = details.files ? details.files[0] : "probe";
        calls.push(["script", label]);
        if (details.func) return [{ result: readabilityLoaded }];
        if (options.failOn === label) throw new Error("inject failed");
        if (label === "vendor/Readability.js") readabilityLoaded = true;
        return [];
      },
    },
  };
}

test("clicking the icon injects Readability once, then the page script", async () => {
  const chromeApi = fakeChrome();
  await onActionClicked({ id: 4, url: "https://example.com/a#part" }, chromeApi);

  assert.deepEqual(
    chromeApi.calls.filter(([kind]) => kind === "script").map(([, label]) => label),
    ["probe", "vendor/Readability.js", "src/extract.js"]
  );
  assert.deepEqual(chromeApi.calls[0], ["badge", ""]);
  assert.deepEqual(chromeApi.calls[1], ["title", "Copy article"]);
});

test("a later click does not inject Readability again", async () => {
  const chromeApi = fakeChrome({ readabilityLoaded: true });
  await onActionClicked({ id: 4, url: "https://example.com/a" }, chromeApi);

  assert.deepEqual(
    chromeApi.calls.filter(([kind]) => kind === "script").map(([, label]) => label),
    ["probe", "src/extract.js"]
  );
});

test("restricted pages and injection failures set an error badge", async () => {
  const restricted = fakeChrome();
  await onActionClicked({ id: 4, url: "chrome://newtab/" }, restricted);
  assert.equal(restricted.calls.some(([kind]) => kind === "script"), false);
  assert.deepEqual(
    restricted.calls.filter(([kind]) => kind === "badge" || kind === "title"),
    [
      ["badge", "!"],
      ["title", "Can't copy this page"],
    ]
  );

  const broken = fakeChrome({ failOn: "vendor/Readability.js" });
  await onActionClicked({ id: 9, url: "https://example.com/a" }, broken);
  assert.ok(broken.calls.some(([kind, text]) => kind === "badge" && text === "!"));
  assert.ok(broken.calls.some(([, title]) => title === "Can't copy this page"));
});

test("a newer error badge outlives the previous timer", async () => {
  const chromeApi = fakeChrome();
  await showFailure(chromeApi, 20);
  await showFailure(chromeApi, 60);
  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(
    chromeApi.calls.filter(([kind]) => kind === "badge").at(-1)[1],
    "!"
  );
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(chromeApi.calls.at(-2), ["badge", ""]);
  assert.deepEqual(chromeApi.calls.at(-1), ["title", "Copy article"]);
});

function pdfChrome(copyPdf) {
  const chromeApi = fakeChrome();
  chromeApi.storage = {
    local: {
      async get() {
        return { copyPdf };
      },
    },
  };
  return chromeApi;
}

test("the pdf switch stays off and article copying is unchanged", async () => {
  const chromeApi = pdfChrome(false);
  let called = false;
  await onActionClicked({ id: 4, url: "https://cdn.example/paper.pdf" }, chromeApi, {
    async copyPdf() {
      called = true;
      return true;
    },
  });
  assert.equal(called, false);
  assert.ok(chromeApi.calls.some(([, label]) => label === "src/extract.js"));
  assert.deepEqual(chromeApi.calls[1], ["title", "Copy article"]);
});

test("the pdf switch copies a pdf and still copies a normal article", async () => {
  const pdfPage = pdfChrome(true);
  const urls = [];
  await onActionClicked({ id: 4, url: "https://cdn.example/paper.pdf#page=2" }, pdfPage, {
    async copyPdf(url) {
      urls.push(url);
      return true;
    },
  });
  assert.deepEqual(urls, ["https://cdn.example/paper.pdf#page=2"]);
  assert.equal(pdfPage.calls.some(([kind]) => kind === "script"), false);
  assert.ok(pdfPage.calls.some(([kind, text]) => kind === "badge" && text === "OK"));
  assert.ok(pdfPage.calls.some(([, title]) => title === "Copied"));

  const article = pdfChrome(true);
  await onActionClicked({ id: 5, url: "https://example.com/story" }, article, {
    async copyPdf(url) {
      urls.push(url);
      return true;
    },
  });
  assert.deepEqual(urls, ["https://cdn.example/paper.pdf#page=2"]);
  assert.deepEqual(
    article.calls.filter(([kind]) => kind === "script").map(([, label]) => label),
    ["probe", "vendor/Readability.js", "src/extract.js"]
  );
});

test("the pdf switch does not download a private pdf", async () => {
  const chromeApi = pdfChrome(true);
  let called = false;
  await onActionClicked({ id: 4, url: "http://127.0.0.1/secret.pdf" }, chromeApi, {
    async copyPdf() {
      called = true;
      return true;
    },
  });
  assert.equal(called, false);
  assert.ok(chromeApi.calls.some(([, title]) => title === "Couldn't read this PDF"));
});

test("the pdf switch is a checkbox on the extension icon", async () => {
  const created = [];
  const chromeApi = {
    storage: {
      local: {
        async get() {
          return { copyPdf: true };
        },
      },
    },
    action: {
      async setTitle(details) {
        created.push(["title", details.title]);
      },
    },
    contextMenus: {
      async removeAll() {},
      async create(item) {
        created.push(["menu", item]);
      },
    },
  };
  await registerPdfToggle(chromeApi);
  const item = created.find(([kind]) => kind === "menu")[1];
  assert.equal(item.id, "copyx-copy-pdf");
  assert.equal(item.title, "Copy PDFs");
  assert.equal(item.type, "checkbox");
  assert.equal(item.checked, true);
  assert.deepEqual(item.contexts, ["action"]);
  assert.deepEqual(created.at(-1), ["title", "Copy article or PDF"]);
});

test("the error badge clears itself", async () => {
  const chromeApi = fakeChrome();
  await showFailure(chromeApi, 0);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(chromeApi.calls.at(-2), ["badge", ""]);
  assert.deepEqual(chromeApi.calls.at(-1), ["title", "Copy article"]);
});
