import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore, seed, mutate, command } from "../server/store.mjs";
import {
  flushOutbox,
  bitrixTransport,
  validateMapping,
} from "../server/bitrix.mjs";
const mapping = Object.fromEntries(
  ["member", "application", "opportunity"].map((t, i) => [
    t,
    {
      entityTypeId: 100 + i,
      externalKeyField: "ufCrmExternalKey",
      fields: { title: "title", status: "ufCrmStatus" },
    },
  ]),
);
function fixture() {
  const db = openStore();
  seed(db);
  command(db, { id: "student-1", role: "student" }, "accept-key", {}, () =>
    mutate(db, { id: "student-1", role: "student" }, "accept", {}),
  );
  return db;
}
test("Bitrix upsert finds existing item; retries do not add a duplicate", async () => {
  const db = fixture();
  let adds = 0,
    updates = 0;
  let item = null;
  const call = async (method, params) => {
    if (method === "crm.item.list") return { items: item ? [item] : [] };
    if (method === "crm.item.add") {
      adds++;
      item = { id: 123, ...params.fields };
      return { item };
    }
    updates++;
    return { item };
  };
  assert.deepEqual(await flushOutbox(db, mapping, call), {
    sent: 1,
    failed: 0,
  });
  db.prepare("UPDATE outbox SET status='PENDING'").run();
  await flushOutbox(db, mapping, call);
  assert.equal(adds, 1);
  assert.equal(updates, 1);
  db.close();
});
test("uncertain add does not blindly create again", async () => {
  const db = fixture();
  let adds = 0;
  const call = async (method) => {
    if (method === "crm.item.list") return { items: [] };
    adds++;
    throw Object.assign(Error("Timeout"), { uncertain: true });
  };
  await flushOutbox(db, mapping, call);
  assert.equal(
    db.prepare("SELECT status FROM outbox").get().status,
    "UNCERTAIN",
  );
  await flushOutbox(db, mapping, call);
  assert.equal(adds, 1);
  db.close();
});
test("mapping and webhook configuration fail before network", () => {
  assert.throws(
    () => validateMapping({ ...mapping, member: { entityTypeId: 0 } }),
    /entityTypeId/,
  );
  assert.throws(
    () => bitrixTransport("http://example.test/rest/1/key/"),
    /HTTPS/,
  );
  assert.throws(
    () => bitrixTransport("https://example.test/rest/1/key/?secret=x"),
    /HTTPS/,
  );
});
test("new changes during sync stay pending instead of being lost", async () => {
  const db = fixture();
  let changed = false;
  const call = async (method) => {
    if (method === "crm.item.list") {
      if (!changed) {
        changed = true;
        const u = { id: "student-1", role: "student" };
        command(db, u, "during-sync-key", {}, () =>
          mutate(db, u, "apply", { opportunity: "career", version: 1 }),
        );
      }
      return {
        items: [{ id: 123, ufCrmExternalKey: "club:member:student-1" }],
      };
    }
    return { item: { id: 123 } };
  };
  await flushOutbox(db, mapping, call);
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) n FROM outbox WHERE type='member' AND status='PENDING'",
      )
      .get().n,
    1,
  );
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) n FROM outbox WHERE type='member' AND status='SENT'",
      )
      .get().n,
    1,
  );
  db.close();
});
