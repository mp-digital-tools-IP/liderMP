import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { checkPortalConnection } from "../server/bitrix-admin.mjs";
import { createApp } from "../server/app.mjs";
import { openStore } from "../server/store.mjs";

const env = {
  BITRIX_WEBHOOK_URL: "https://example.test/rest/1/testing-only/",
  BITRIX_MAPPING_FILE: "fake-path",
};
const config = {
  member: {
    entityTypeId: 1122,
    categoryId: 213,
    externalKeyMode: "personId",
    useOriginalUfNames: true,
    externalKeyField: "UF_CRM_12_STUDENT_ID",
    fields: { title: "title", group: "UF_CRM_12_STUDY_GROUP" },
  },
  application: {
    entityTypeId: 1124,
    externalKeyField: "ufCrmApplicationKey",
    fields: { title: "title" },
  },
  opportunity: {
    entityTypeId: 1126,
    externalKeyField: "ufCrmOpportunityKey",
    fields: { title: "title" },
  },
};
const fields = Object.fromEntries(
  [
    "title",
    "UF_CRM_12_STUDENT_ID",
    "UF_CRM_12_STUDY_GROUP",
    "ufCrmApplicationKey",
    "ufCrmOpportunityKey",
  ].map((k) => [k, { type: "string", isMultiple: false, isReadOnly: false }]),
);
fields.categoryId = { type: "integer", isMultiple: false, isReadOnly: false };
function fakeTransport(log, keys = fields) {
  return () => async (method, params) => {
    log.push(method);
    if (method === "crm.type.list")
      return {
        types: [{ title: "Участники клуба", id: 12, entityTypeId: 1122 }],
      };
    if (method === "crm.category.list")
      return {
        categories: [
          {
            id: "213",
            name: "Тестовый набор",
            entityTypeId: params.entityTypeId,
          },
        ],
      };
    if (method === "crm.item.fields") return { fields: keys };
    throw Error("No records permitted");
  };
}
test("Administration checks real mapping semantics with schema-only methods; no webhook or user records reach UI", async () => {
  const methods = [];
  const result = await checkPortalConnection(
    env,
    fakeTransport(methods),
    () => config,
  );
  assert.equal(result.status, "SCHEMA_VERIFIED");
  assert.equal(result.member.expected, 24);
  assert.equal(result.member.found, 2);
  assert.equal(result.member.missing.length, 22);
  assert.equal(result.categoryId, 213);
  assert.equal(result.mutations, 0);
  assert.equal(result.checks.length, 3);
  assert.deepEqual([...new Set(methods)].sort(), [
    "crm.category.list",
    "crm.item.fields",
    "crm.type.list",
  ]);
  assert.ok(!JSON.stringify(result).includes("testing-only"));
  const partial = await checkPortalConnection(
    { BITRIX_WEBHOOK_URL: env.BITRIX_WEBHOOK_URL },
    fakeTransport([]),
  );
  assert.equal(partial.status, "MEMBER_ONLY");
  assert.equal(partial.member.studentKey, config.member.externalKeyField);
});
test("A missing webhook, incorrect funnel, incompatible key or private upstream error never produces a connected status", async () => {
  assert.equal((await checkPortalConnection({})).status, "NOT_CONFIGURED");
  const invalid = { ...config, member: { ...config.member, categoryId: 72 } };
  assert.equal(
    (await checkPortalConnection(env, fakeTransport([]), () => invalid)).status,
    "CARD_MISMATCH",
  );
  const badKey = { ...fields, UF_CRM_12_STUDENT_ID: { type: "integer" } };
  assert.equal(
    (await checkPortalConnection(env, fakeTransport([], badKey), () => config))
      .status,
    "KEY_MISMATCH",
  );
  const problem = await checkPortalConnection(env, () => {
    throw Error(env.BITRIX_WEBHOOK_URL);
  });
  assert.deepEqual(problem, { status: "SCHEMA_UNAVAILABLE", mutations: 0 });
});
test("A live admin can check REST metadata with SSO; arbitrary webhook overrides, other roles and demo deletion are blocked", async (t) => {
  const db = openStore();
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "test";
  const origin = "https://lk.example.test",
    issuer = "https://identity.example.test";
  const log = [];
  const { server } = createApp({
    db,
    mode: "production",
    origin,
    issuer,
    audience: "club",
    jwks: issuer + "/keys",
    keyResolver: createLocalJWKSet({ keys: [jwk] }),
    roleBindings: {
      operator: { role: "operator", personId: "op", scope: ["career"] },
      admin: { role: "admin", personId: "a", scope: [] },
    },
    inspectCrm: () =>
      checkPortalConnection(env, fakeTransport(log), () => config),
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
    db.close();
  });
  async function request(subject, path = "bitrix/check") {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setIssuedAt()
      .setExpirationTime("5m")
      .setIssuer(issuer)
      .setAudience("club")
      .setSubject(subject)
      .sign(privateKey);
    return fetch(
      "http://127.0.0.1:" + server.address().port + "/api/admin/" + path,
      {
        method: "POST",
        headers: {
          origin,
          authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          url: "https://other.invalid/",
          confirm: true,
          action: "clear",
          version: 1,
        }),
      },
    );
  }
  assert.equal((await request("operator")).status, 403);
  assert.equal((await request("admin", "demo-data")).status, 404);
  assert.equal(log.length, 0);
  const result = await request("admin");
  assert.equal(result.status, 200);
  assert.equal((await result.json()).status, "SCHEMA_VERIFIED");
  assert.ok(log.length > 0);
});
