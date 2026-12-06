// From the repository root: node --test tests/auth-callback.test.mjs (Node 22.18+).
import assert from "node:assert/strict";
import { test } from "node:test";
import { authCallbackUrl, createAuthCompleter, readAuthCallback } from "../frontend/lib/auth-callback.ts";

test("supported HTTPS and dev loopback callbacks have exact paths", () => {
  assert.equal(authCallbackUrl("https://reso.example"), "https://reso.example/auth/callback/");
  assert.equal(authCallbackUrl("https://reso.example", "company"), "https://reso.example/auth/callback/?next=company");
  assert.equal(authCallbackUrl("http://localhost:3000"), "http://localhost:3000/auth/callback/");
  assert.equal(authCallbackUrl("http://[::1]:3000"), "http://[::1]:3000/auth/callback/");
  for (const origin of ["http://reso.example", "file:///Reso", "http://localhost.evil.example:3000"]) {
    assert.throws(() => authCallbackUrl(origin));
  }
});

test("unknown, external, and repeated next values only return home", () => {
  for (const next of ["//attacker.example", "https://attacker.example", "/company/", "company&next=company"]) {
    assert.equal(readAuthCallback("?code=fixture&next=" + next).destination, "/");
  }
  assert.equal(readAuthCallback("?code=fixture&next=company").destination, "/company/");
});

test("scrubs callback before a single exchange across duplicate mounts", async () => {
  const actions = [];
  const finish = createAuthCompleter(
    () => "?code=fixture&next=company",
    () => { actions.push("scrub"); },
    async (code) => { actions.push("exchange"); assert.equal(code, "fixture"); return true; },
  );
  const a = finish();
  const b = finish();
  assert.equal(a, b);
  assert.deepEqual(await a, { status: "ok", destination: "/company/" });
  assert.deepEqual(actions, ["scrub", "exchange"]);
});

test("invalid, declined, and failed exchanges are scrubbed without disclosing diagnostics", async () => {
  for (const query of ["", "?code=a&code=b", "?code=&error=access_denied", "?code=x&error=denied"]) {
    let scrubbed = false;
    let called = false;
    const finish = createAuthCompleter(() => query, () => { scrubbed = true; }, async () => { called = true; return true; });
    assert.deepEqual(await finish(), { status: "error", destination: "/" });
    assert.equal(scrubbed, true);
    assert.equal(called, false);
  }
  const finish = createAuthCompleter(() => "?code=x", () => {}, async () => { throw new Error("sensitive example"); });
  assert.deepEqual(await finish(), { status: "error", destination: "/" });
});
