import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";

const check = fileURLToPath(new URL("./check-mobile-backend.mjs", import.meta.url));
function validate(url = "", discovery = "") {
  return spawnSync(process.execPath, [check], {
    env: { ...process.env, NEXT_PUBLIC_BACKEND_URL: url, NEXT_PUBLIC_BACKEND_CONFIG_URL: discovery },
    encoding: "utf8",
  });
}

test("only explicit, device-reachable-looking HTTPS addresses are accepted for a mobile bundle", () => {
  assert.equal(validate().status, 0);
  assert.equal(validate("https://api.example.test/rag").status, 0);
  for (const invalid of ["http://api.example.test", "https://localhost:8000", "https://[::1]", "https://user:secret@example.test", "https://example.test?key=abc", "https://example.test#fragment", "not a URL"]) {
    const result = validate(invalid);
    assert.equal(result.status, 1, invalid);
    assert.doesNotMatch(result.stderr, /user:secret|key=abc/);
  }
  assert.equal(validate("", "https://config.example.test").status, 1);
});

test("native client stays offline until trusted HTTPS is configured and does not follow redirects", async () => {
  const store = new Map([["reso-backend-discovered-v1", "https://legacy-discovery.example.test"]]);
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  };
  globalThis.androidBridge = {};
  globalThis.window = globalThis;
  globalThis.location = { href: "https://localhost/" };
  const client = await import("../lib/api-client.ts");
  try {
    assert.equal(await client.getBackendUrl(), "");
    assert.equal(await client.checkBackend(), "offline");
    await assert.rejects(client.apiFetch("/api/ask"), /Connect a trusted HTTPS backend/);
    await assert.rejects(client.setBackendUrl("http://localhost:8000"), /trusted HTTPS/);
    const requests = [];
    globalThis.fetch = async (url, options) => {
      requests.push({ url, options });
      return Response.json({ status: "ok" });
    };
    assert.equal(await client.setBackendUrl("https://api.example.test"), "https://api.example.test");
    assert.equal(await client.checkBackend(), "online");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "https://api.example.test/health");
    assert.equal(requests[0].options.redirect, "error");
    assert.equal(requests[0].options.credentials, "omit");
    assert.match(requests[0].options.headers.get("X-Reso-Session"), /^[0-9a-f]{32}$/);
  } finally {
    delete globalThis.androidBridge;
    delete globalThis.window;
    delete globalThis.location;
  }
});
