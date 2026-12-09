import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inspectBitrixFields,
  inspectIdentityConfig,
} from "../server/check-integrations.mjs";
const mapping = () =>
  Object.fromEntries(
    ["member", "application", "opportunity"].map((type, i) => [
      type,
      {
        entityTypeId: 100 + i,
        externalKeyField: "ufCrmExternalKey",
        fields: { title: "title", status: "ufCrmStatus" },
      },
    ]),
  );
test("integration preflight reads field schemas without record mutations", async () => {
  const calls = [];
  const results = await inspectBitrixFields(
    mapping(),
    async (method, params) => {
      calls.push([method, params]);
      return { fields: { title: {}, ufCrmExternalKey: {}, ufCrmStatus: {} } };
    },
  );
  assert.equal(results.length, 3);
  assert.ok(calls.every(([method]) => method === "crm.item.fields"));
  await assert.rejects(
    inspectBitrixFields(mapping(), async () => ({ fields: { title: {} } })),
    /Missing REST fields/,
  );
});
test("identity preflight is offline and fails closed for missing server bindings", () => {
  const old = globalThis.fetch;
  globalThis.fetch = () => {
    throw Error("Network must not be used");
  };
  const env = {
    APP_ORIGIN: "https://lk.example.test",
    SSO_ISSUER: "https://identity.example.test",
    SSO_AUDIENCE: "club",
    SSO_JWKS_URL: "https://identity.example.test/jwks",
  };
  try {
    assert.deepEqual(
      inspectIdentityConfig(env, {
        "synthetic-sub": {
          personId: "synthetic-person",
          role: "student",
          scope: [],
        },
      }),
      { status: "CONFIGURED_NOT_CONNECTED", bindings: 1 },
    );
    assert.throws(() => inspectIdentityConfig(env, {}), /requires/);
  } finally {
    globalThis.fetch = old;
  }
});
