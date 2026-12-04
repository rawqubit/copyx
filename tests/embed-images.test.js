const test = require("node:test");
const assert = require("node:assert/strict");

const { embedImageUrls } = require("../src/background.js");

test("embedImageUrls downloads public images and keeps their data URLs", async () => {
  const fetched = [];
  const images = await embedImageUrls(
    [
      "https://cdn.example/a.png",
      "https://cdn.example/a.png",
      "http://127.0.0.1/secret.png",
      "https://10.1.2.3/secret.png",
      "https://user:pass@cdn.example/secret.png",
      "javascript:alert(1)",
      "notaurl",
    ],
    {
      async fetch(url) {
        fetched.push(url);
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/png" },
        });
      },
      async toDataUrl(blob) {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
      },
    }
  );

  assert.deepEqual(fetched, ["https://cdn.example/a.png"]);
  assert.equal(images["https://cdn.example/a.png"], "data:image/png;base64,AQID");
});

test("embedImageUrls accepts an image served without an image content type", async () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  let decoded = false;
  const images = await embedImageUrls(["https://cdn.example/a.png"], {
    async fetch() {
      return new Response(png, { status: 200, headers: { "content-type": "application/octet-stream" } });
    },
    async toDataUrl(blob) {
      decoded = true;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      assert.equal(bytes[0], 0x89);
      assert.equal(blob.type, "image/png");
      return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
    },
  });
  assert.equal(decoded, true);
  assert.match(images["https://cdn.example/a.png"], /^data:image\/png;base64,/);
});

test("embedImageUrls tries the article address and then a credentialed request", async () => {
  const attempts = [];
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1]);
  const images = await embedImageUrls(["https://cdn.example/a.png"], {
    referrer: "https://news.example/story",
    async fetch(_url, options) {
      attempts.push(options);
      if (options.credentials !== "include") {
        return new Response("", { status: 403, headers: { "content-type": "text/plain" } });
      }
      return new Response(png, { status: 200, headers: { "content-type": "image/png" } });
    },
    async toDataUrl() {
      return "data:image/png;base64,abc";
    },
  });
  assert.equal(attempts[0].cache, "force-cache");
  assert.equal(attempts[0].referrer, "https://news.example/story");
  assert.equal(attempts.some((options) => options.credentials === "include" && options.referrer), true);
  assert.equal(images["https://cdn.example/a.png"], "data:image/png;base64,abc");
});

test("embedImageUrls keeps going past a dozen photos", async () => {
  const urls = Array.from({ length: 13 }, (_, index) => `https://cdn.example/${index}.png`);
  const fetched = [];
  const images = await embedImageUrls(urls, {
    async fetch(url) {
      fetched.push(url);
      return new Response(Uint8Array.from([1]), { status: 200, headers: { "content-type": "image/png" } });
    },
    async toDataUrl() {
      return "data:image/png;base64,AA==";
    },
  });
  assert.deepEqual(fetched.slice().sort(), urls.slice().sort());
  assert.equal(Object.keys(images).length, 13);
});

test("embedImageUrls drops an image that resolved to a private address", async () => {
  const images = await embedImageUrls(["https://cdn.example/a.png"], {
    async fetch() {
      return {
        ok: true,
        status: 200,
        url: "http://127.0.0.1/secret.png",
        headers: { get: () => "image/png" },
        async blob() {
          throw new Error("should not read");
        },
      };
    },
    async toDataUrl() {
      throw new Error("should not decode");
    },
  });
  assert.deepEqual(images, {});
});

test("embedImageUrls still embeds bytes when the page cannot draw the image", async () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7, 6]);
  const images = await embedImageUrls(["https://cdn.example/a.png"], {
    async fetch() {
      return new Response(png, { status: 200, headers: { "content-type": "image/png" } });
    },
  });
  const data = images["https://cdn.example/a.png"];
  assert.match(data, /^data:image\/png;base64,/);
  assert.deepEqual([...Buffer.from(data.split(",")[1], "base64")], [...png]);
});

test("embedImageUrls skips responses that are not images", async () => {
  const images = await embedImageUrls(["https://cdn.example/page"], {
    async fetch() {
      return new Response("hello", { status: 200, headers: { "content-type": "text/html" } });
    },
    async toDataUrl() {
      throw new Error("should not decode");
    },
  });
  assert.deepEqual(images, {});
});
