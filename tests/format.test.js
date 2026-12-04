const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!doctype html><html><body></body></html>");
globalThis.DOMParser = dom.window.DOMParser;
globalThis.Node = dom.window.Node;

const { formatArticle } = require("../src/extract.js");

test("formatArticle writes title, text, structure, and a hash-less URL", () => {
  const markdown = formatArticle({
    title: "Hello",
    contentHtml: [
      "<div>",
      "<p>One <a href=\"https://x.com\">link</a>.</p>",
      "<p>A &amp; <strong>B</strong></p>",
      "<h2>Section</h2>",
      "<ul><li>A<ul><li>A1</li></ul></li><li>B</li></ul>",
      "<ol><li>First</li><li>Second</li></ol>",
      "<blockquote><p>Quoted</p><p>Again</p></blockquote>",
      "<pre><code>const x = 1;</code></pre>",
      "<p>Before <img alt=\"cat\" src=\"c.png\"> after<br>next</p>",
      "<p>Hi<script>alert(1)</script> there</p>",
      "<table><tr><th>Col</th><th>Val</th></tr><tr><td>n</td><td>1</td></tr></table>",
      "</div>",
    ].join(""),
    url: "https://example.com/a#section",
  });

  assert.equal(
    markdown,
    [
      "# Hello",
      "",
      "One link.",
      "",
      "A & B",
      "",
      "## Section",
      "",
      "- A",
      "  - A1",
      "- B",
      "",
      "1. First",
      "2. Second",
      "",
      "> Quoted",
      ">",
      "> Again",
      "",
      "```",
      "const x = 1;",
      "```",
      "",
      "Before ![cat](https://example.com/c.png) after",
      "next",
      "",
      "Hi there",
      "",
      "| Col | Val |",
      "| --- | --- |",
      "| n | 1 |",
      "",
      "https://example.com/a",
    ].join("\n")
  );
});

test("formatArticle drops a heading that repeats the title", () => {
  const markdown = formatArticle({
    title: "Hello",
    contentHtml: "<h1>Hello</h1><p>Body</p>",
    url: "https://example.com/a",
  });
  assert.equal(markdown, ["# Hello", "", "Body", "", "https://example.com/a"].join("\n"));
});

test("formatArticle keeps a title when the body is empty and returns null when both are empty", () => {
  assert.equal(
    formatArticle({ title: "Hello", contentHtml: "<p> </p>", url: "https://example.com/a#x" }),
    ["# Hello", "", "https://example.com/a"].join("\n")
  );
  assert.equal(
    formatArticle({ title: " ", contentHtml: "<p> </p><script>nope</script>", url: "https://example.com/a" }),
    null
  );
});

test("formatArticle keeps article images and resolves their addresses", () => {
  const markdown = formatArticle({
    title: "Hello",
    contentHtml: [
      "<figure>",
      "<picture><source srcset=\"wide.jpg 2x\"><img alt=\"a]b\" data-src=\"/photos/harbor.jpg\"></picture>",
      "<figcaption>The harbor</figcaption>",
      "</figure>",
      "<p><img alt=\"Chart\" src=\"https://cdn.example/chart.png?x=1\"></p>",
    ].join(""),
    url: "https://example.com/news/story#top",
  });

  assert.equal(
    markdown,
    [
      "# Hello",
      "",
      "![a\\]b](https://example.com/photos/harbor.jpg)",
      "",
      "The harbor",
      "",
      "![Chart](https://cdn.example/chart.png?x=1)",
      "",
      "https://example.com/news/story",
    ].join("\n")
  );
});

test("formatArticle uses the large photo instead of a small or placeholder address", () => {
  const sized = formatArticle({
    title: "Hello",
    contentHtml:
      '<p><img alt="Hero" src="https://cdn.example/hero.jpg?w=80" srcset="https://cdn.example/hero.jpg?w=80 80w, https://cdn.example/hero.jpg?w=1600 1600w"></p>',
    url: "https://example.com/news/story",
  });
  assert.match(sized, /!\[Hero\]\(https:\/\/cdn\.example\/hero\.jpg\?w=1600\)/);

  const lazy = formatArticle({
    title: "Hello",
    contentHtml:
      '<p><img alt="Hero" class="lazyload" src="https://cdn.example/tiny.jpg" data-src="https://cdn.example/hero.jpg"></p>',
    url: "https://example.com/news/story",
  });
  assert.match(lazy, /!\[Hero\]\(https:\/\/cdn\.example\/hero\.jpg\)/);
  assert.equal(lazy.includes("tiny.jpg"), false);

  const spacer = formatArticle({
    title: "Hello",
    contentHtml:
      '<p><img alt="Hero" src="data:image/svg+xml,%3Csvg%3E%3C/svg%3E" data-src="https://cdn.example/hero.jpg"></p>',
    url: "https://example.com/news/story",
  });
  assert.match(spacer, /!\[Hero\]\(https:\/\/cdn\.example\/hero\.jpg\)/);
});

test("formatArticle keeps a photo that is already stored in the page", () => {
  const data = `data:image/png;base64,${"A".repeat(240)}`;
  const markdown = formatArticle({
    title: "Hello",
    contentHtml: `<p><img alt="Shot" src="${data}"></p>`,
    url: "https://example.com/a",
  });
  assert.match(markdown, /!\[Shot\]\(data:image\/png;base64,A+\)/);
});

test("formatArticle keeps a full image address when srcset is only an alternate", () => {
  const markdown = formatArticle({
    title: "Hello",
    contentHtml:
      '<p><img alt="Hero" src="https://cdn.example/hero.jpg" srcset="https://cdn.example/hero-400.jpg 400w"></p>',
    url: "https://example.com/a",
  });
  assert.match(markdown, /!\[Hero\]\(https:\/\/cdn\.example\/hero\.jpg\)/);
});

test("formatArticle lengthens the code fence when the snippet contains backticks", () => {
  const markdown = formatArticle({
    title: "",
    contentHtml: "<pre><code>use ```js</code></pre>",
    url: "",
  });
  assert.equal(markdown, ["````", "use ```js", "````"].join("\n"));
});
