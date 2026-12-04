const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const { formatArticle } = require("../src/extract.js");

test("Readability drops the surrounding page and formatArticle keeps the story", () => {
  const html = `<!doctype html>
    <html>
      <head><title>Shipping news</title></head>
      <body>
        <nav>Home About Subscribe</nav>
        <article>
          <h1>Shipping news</h1>
          <p>The harbor opened <a href="https://example.com/port">early</a> today.</p>
          <figure><img alt="Harbor" src="/images/harbor.jpg"><figcaption>Boats at dawn</figcaption></figure>
          <h2>What followed</h2>
          <ul><li>Boats</li><li>Gulls</li></ul>
        </article>
        <aside>Subscribe now for weekend briefs</aside>
      </body>
    </html>`;
  const dom = new JSDOM(html, {
    url: "https://news.example/harbor#comments",
    runScripts: "dangerously",
  });
  const script = dom.window.document.createElement("script");
  script.textContent = fs.readFileSync(path.join(__dirname, "../vendor/Readability.js"), "utf8");
  dom.window.document.head.appendChild(script);
  globalThis.DOMParser = dom.window.DOMParser;
  globalThis.Node = dom.window.Node;

  const article = new dom.window.Readability(dom.window.document.cloneNode(true)).parse();
  const markdown = formatArticle({
    title: article.title,
    contentHtml: article.content,
    url: dom.window.location.href,
  });

  assert.equal(markdown.startsWith("# Shipping news\n"), true);
  assert.match(markdown, /The harbor opened early today\./);
  assert.match(markdown, /!\[Harbor\]\(https:\/\/news\.example\/images\/harbor\.jpg\)/);
  assert.match(markdown, /Boats at dawn/);
  assert.match(markdown, /## What followed/);
  assert.match(markdown, /- Boats\n- Gulls/);
  assert.equal(markdown.endsWith("\n\nhttps://news.example/harbor"), true);
  assert.equal(markdown.includes("Subscribe"), false);
  assert.equal(markdown.includes("Home About"), false);
});
