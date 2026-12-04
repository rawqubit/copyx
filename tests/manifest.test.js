const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("manifest is a popup-free action that can script the active tab", () => {
  const root = path.join(__dirname, "..");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background.service_worker, "src/background.js");
  assert.equal(manifest.action.default_popup, undefined);
  assert.equal(manifest.action.default_title, "Copy article");
  assert.equal(manifest.options_ui.page, "src/options.html");
  assert.deepEqual(
    [...manifest.permissions].sort(),
    ["activeTab", "clipboardWrite", "contextMenus", "offscreen", "scripting", "storage"]
  );
  assert.deepEqual(manifest.host_permissions, ["http://*/*", "https://*/*"]);

  for (const file of [
    manifest.background.service_worker,
    "src/extract.js",
    "src/options.html",
    "src/options.js",
    "src/offscreen.html",
    "src/offscreen.js",
    "src/pdf-text.js",
    "vendor/pdfjs/pdf.min.mjs",
    "vendor/pdfjs/pdf.worker.min.mjs",
    "vendor/pdfjs/cmaps/78-EUC-H.bcmap",
    "vendor/Readability.js",
    ...Object.values(manifest.icons),
  ]) {
    assert.equal(fs.existsSync(path.join(root, file)), true, file);
  }
});
