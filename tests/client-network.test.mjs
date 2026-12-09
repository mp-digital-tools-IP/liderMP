import { test } from "node:test";
import assert from "node:assert/strict";
import { execute } from "../src/api.js";
test("uncertain network result retains the same command key across user retry", async () => {
  const original = globalThis.fetch,
    keys = [];
  globalThis.fetch = async (_, options) => {
    keys.push(options.headers["Idempotency-Key"]);
    throw TypeError("Network down");
  };
  try {
    await assert.rejects(
      execute("adjust", {
        person: "synthetic",
        amount: -100,
        reason: "test-network",
      }),
      /Связь/,
    );
    globalThis.fetch = async (_, options) => {
      keys.push(options.headers["Idempotency-Key"]);
      return new Response('{"ok":true}', { status: 200 });
    };
    assert.deepEqual(
      await execute("adjust", {
        person: "synthetic",
        amount: -100,
        reason: "test-network",
      }),
      { ok: true },
    );
    assert.equal(new Set(keys).size, 1);
  } finally {
    globalThis.fetch = original;
  }
});
test("definitive validation rejection releases the command key for a corrected attempt", async () => {
  const original = globalThis.fetch,
    keys = [];
  globalThis.fetch = async (_, options) => {
    keys.push(options.headers["Idempotency-Key"]);
    return new Response('{"error":"Invalid"}', { status: 400 });
  };
  try {
    await assert.rejects(execute("adjust", { reason: "bad-input" }), /Invalid/);
    await assert.rejects(execute("adjust", { reason: "bad-input" }), /Invalid/);
    assert.notEqual(keys[0], keys[1]);
  } finally {
    globalThis.fetch = original;
  }
});
