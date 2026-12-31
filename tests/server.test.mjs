import test from "node:test";
import assert from "node:assert/strict";
import { createAppServer } from "../server.mjs";

async function withServer(fn) {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    server.close();
  }
}

test("archive endpoint serves 16 cards and 5 presets", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/archive`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.cards.length, 16);
    assert.equal(data.presets.length, 5);
    assert.equal(typeof data.geminiConnected, "boolean");
  });
});

test("challenge endpoint answers preset in counter mode without a key", async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/challenge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claim: "I kept shipping through December 2026." }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.verdict, "Supported");
    assert.ok(data.citations.length >= 2);
    for (const c of data.citations) assert.ok(c.id && c.title);
    if (!process.env.GEMINI_API_KEY) {
      assert.equal(data.source, "counter-mode");
      assert.match(data.notice, /Counter mode/);
    }
  });
});

test("challenge endpoint rejects bad input", async () => {
  await withServer(async (base) => {
    const long = await fetch(`${base}/api/challenge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claim: "x".repeat(300) }),
    });
    assert.equal(long.status, 400);
    const wrongType = await fetch(`${base}/api/challenge`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "hello",
    });
    assert.equal(wrongType.status, 415);
    const get = await fetch(`${base}/api/challenge`);
    assert.equal(get.status, 405);
  });
});

test("static page serves and unknown paths 404", async () => {
  await withServer(async (base) => {
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Proof at the Counter/);
    const missing = await fetch(`${base}/nope.txt`);
    assert.equal(missing.status, 404);
  });
});

test("frontend bundle contains no API key material", async () => {
  await withServer(async (base) => {
    for (const path of ["/", "/app.js", "/styles.css"]) {
      const text = await (await fetch(`${base}${path}`)).text();
      assert.ok(!/GEMINI_API_KEY|AIza[0-9A-Za-z_-]{10,}/.test(text), path);
    }
  });
});
