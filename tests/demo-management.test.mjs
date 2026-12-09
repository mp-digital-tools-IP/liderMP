import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../server/app.mjs";
import { openStore, seed, snapshot, mutate } from "../server/store.mjs";
import { demoAccount } from "../server/demo-data.mjs";
import { prepareDemo, changeDemo, demoStatus } from "../server/demo-state.mjs";
import { assertLiveDatabase } from "../server/bitrix.mjs";
import { importRegistry } from "../server/import.mjs";

const admin = demoAccount("admin", true);
const student = demoAccount("student", true);
const clear = { action: "clear", version: 1, confirm: true };
const restore = { action: "restore", version: 2, confirm: true };
function tableCount(db, table) {
  return db.prepare("SELECT COUNT(*) n FROM " + table).get().n;
}

test("A full demonstration has five assigned mentors, realistic services and reproducible balances", (t) => {
  const db = openStore();
  t.after(() => db.close());
  prepareDemo(db);
  prepareDemo(db);
  const view = snapshot(db, admin);
  assert.equal(view.staff.length, 5);
  assert.equal(view.people.length, 16);
  assert.equal(view.opportunities.length, 10);
  assert.equal(
    view.meetings.filter(
      (row) => row.status === "COMPLETED" && row.outcome && row.nextStep,
    ).length,
    9,
  );
  for (const mentor of view.staff) {
    assert.ok(
      view.people.some((p) => p.mentor === mentor.id && p.status === "ACTIVE"),
    );
    assert.ok(
      view.meetings.some(
        (row) => row.mentor === mentor.id && row.status === "COMPLETED",
      ),
    );
  }
  assert.equal(
    view.opportunities.filter((o) =>
      o.demoCatalog?.source.startsWith("https://mospolytech.ru/"),
    ).length,
    3,
  );
  assert.equal(
    view.opportunities.filter((o) =>
      o.demoCatalog?.source.startsWith("https://store.mospolytech.ru/"),
    ).length,
    2,
  );
  assert.deepEqual(mutate(db, admin, "reconcile", {}), {
    checked: 16,
    issues: [],
  });
  mutate(db, student, "accept", {});
  const body = { opportunity: "demo-merch-tshirt", version: 1 };
  assert.throws(() => mutate(db, student, "apply", body), /размер/);
  const request = mutate(db, student, "apply", { ...body, answer: "M" });
  assert.ok(
    snapshot(db, demoAccount("operator", true)).applications.some(
      (a) => a.id === request.id && a.answer === "M",
    ),
  );
  const course = view.opportunities.find((o) => o.id === "demo-dpo-design");
  mutate(db, admin, "opportunity", { ...course, quota: course.quota + 1 });
  assert.equal(
    snapshot(db, student).opportunities.find((o) => o.id === course.id)
      .demoCatalog.source,
    course.demoCatalog.source,
  );
});

test("An administrator can clear and restore only a marked demo, leaving zero records after reopening", (t) => {
  const db = openStore();
  t.after(() => db.close());
  prepareDemo(db);
  assert.throws(() => assertLiveDatabase(db), /demo/);
  assert.throws(() => importRegistry(db, [], { apply: true }), /demo/);
  for (const actor of [student, demoAccount("mentor"), demoAccount("operator")])
    assert.throws(
      () => changeDemo(db, actor, clear),
      (e) => e.status === 403,
    );
  assert.throws(
    () => changeDemo(db, admin, { ...clear, confirm: false }),
    (e) => e.status === 400,
  );
  assert.equal(tableCount(db, "people"), 16);
  assert.deepEqual(changeDemo(db, admin, clear), { empty: true, version: 2 });
  assert.deepEqual(prepareDemo(db), { empty: true, version: 2 });
  for (const table of [
    "people",
    "staff",
    "applications",
    "ledger",
    "commands",
    "opportunities",
    "meetings",
    "outbox",
    "audit",
    "service_results",
  ])
    assert.equal(tableCount(db, table), 0, table);
  assert.throws(
    () => changeDemo(db, admin, clear),
    (e) => e.status === 409,
  );
  assert.deepEqual(changeDemo(db, admin, restore), {
    empty: false,
    version: 3,
  });
  assert.equal(tableCount(db, "people"), 16);
  assert.deepEqual(mutate(db, admin, "reconcile", {}).issues, []);
  assert.throws(() => db.exec("DELETE FROM ledger"), /immutable/);
  assert.throws(
    () => changeDemo(db, admin, clear),
    (e) => e.status === 409,
  );
  assert.equal(tableCount(db, "people"), 16);
});
test("A normal, mixed or externally linked database cannot be cleared", (t) => {
  const db = openStore();
  t.after(() => db.close());
  seed(db);
  assert.equal(demoStatus(db), null);
  assert.throws(() => prepareDemo(db), /empty/);
  assert.throws(
    () => changeDemo(db, admin, clear),
    (e) => e.status === 409,
  );
  assert.equal(tableCount(db, "people"), 8);
  const marked = openStore();
  t.after(() => marked.close());
  prepareDemo(marked);
  marked
    .prepare("INSERT INTO crm_links VALUES(?,?)")
    .run("member:student-1", "55");
  assert.throws(() => changeDemo(marked, admin, clear), /вне демонстрации/);
  assert.equal(tableCount(marked, "people"), 16);
  assert.throws(
    () =>
      createApp({
        db: marked,
        mode: "production",
        issuer: "https://identity.test",
        jwks: "https://identity.test/keys",
        audience: "club",
        roleBindings: { sub: admin },
        origin: "https://example.test",
      }),
    /demo database/,
  );
});

test("The portable HTTP demo checks role and CSRF, expires other logins and can refill after an empty restart", async (t) => {
  const db = openStore();
  const origin = "http://127.0.0.1:4188";
  const { server } = createApp({ db, mode: "demo", managedDemo: true, origin });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
    db.close();
  });
  const request = (path, headers = {}, data) =>
    fetch("http://127.0.0.1:" + server.address().port + "/api/" + path, {
      headers: { origin, "Content-Type": "application/json", ...headers },
      ...(data ? { method: "POST", body: JSON.stringify(data) } : {}),
    });
  async function login(role) {
    const response = await request("demo/login", {}, { role });
    assert.equal(response.status, 200);
    return {
      cookie: response.headers.get("set-cookie").split(";")[0],
      "X-CSRF-Token": (await response.json()).csrf,
    };
  }
  assert.equal((await (await request("auth/config")).json()).hasSession, false);
  const guest = await login("student"),
    owner = await login("admin");
  assert.equal(
    (await (await request("auth/config", guest)).json()).hasSession,
    true,
  );
  assert.equal((await request("admin/bitrix/check", owner, {})).status, 403);
  assert.equal((await request("admin/demo-data", guest, clear)).status, 403);
  assert.equal(
    (await request("admin/demo-data", { cookie: owner.cookie }, clear)).status,
    403,
  );
  assert.equal((await request("admin/demo-data", owner, clear)).status, 200);
  assert.equal((await request("session", guest)).status, 401);
  assert.equal(
    (await request("demo/login", {}, { role: "student" })).status,
    409,
  );
  assert.equal(
    (await (await request("snapshot", owner)).json()).people.length,
    0,
  );
  assert.equal((await request("admin/demo-data", owner, restore)).status, 200);
  assert.equal(
    (await (await request("snapshot", owner)).json()).people.length,
    16,
  );
  assert.equal(
    (await request("demo/login", {}, { role: "student" })).status,
    200,
  );
});
