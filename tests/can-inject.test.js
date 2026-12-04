const test = require("node:test");
const assert = require("node:assert/strict");

const { canInject } = require("../src/background.js");

test("canInject allows pages the extension can script", () => {
  assert.equal(canInject("https://example.com/story"), true);
  assert.equal(canInject("http://example.com/story"), true);
  assert.equal(canInject("https://example.com/story#section"), true);
  assert.equal(canInject("file:///tmp/article.html"), true);
});

test("canInject rejects pages Chrome will not inject into", () => {
  assert.equal(canInject(undefined), false);
  assert.equal(canInject(""), false);
  assert.equal(canInject("not a url"), false);
  assert.equal(canInject("chrome://newtab/"), false);
  assert.equal(canInject("chrome-extension://abc/page.html"), false);
  assert.equal(canInject("edge://settings"), false);
  assert.equal(canInject("about:blank"), false);
  assert.equal(canInject("devtools://devtools/bundled/inspector.html"), false);
  assert.equal(canInject("view-source:https://example.com"), false);
  assert.equal(canInject("https://chromewebstore.google.com/detail/copyx"), false);
  assert.equal(canInject("https://chrome.google.com/webstore/category/extensions"), false);
});
