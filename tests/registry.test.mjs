import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore, command, mutate, balances } from "../server/store.mjs";
import { inspectRegistry, importRegistry } from "../server/import.mjs";
const sample = () => ({
  source: "test",
  verifiedBy: "admissions-test",
  verifiedAt: "2026-12-01T10:00:00+03:00",
  academicYear: "2026/2027",
  records: [
    {
      personId: "p1",
      name: "Synthetic",
      faculty: "Test",
      group: "261-000",
      course: 1,
      admitted: true,
      programLevel: "bachelor",
      math: 90,
      physics: 86,
      olympiad: false,
      verified: true,
    },
  ],
});
test("registry preview does not grant membership; apply is explicit and repeatable", () => {
  const db = openStore();
  const input = sample();
  assert.equal(importRegistry(db, input).eligible, 1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM people").get().n, 0);
  assert.equal(importRegistry(db, input, { apply: true }).created, 1);
  assert.equal(importRegistry(db, input, { apply: true }).updated, 1);
  assert.equal(
    db.prepare("SELECT status FROM people").get().status,
    "ELIGIBLE",
  );
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ledger").get().n, 0);
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) n FROM outbox WHERE type=\'member\' AND status=\'PENDING\'",
      )
      .get().n,
    1,
  );
  db.close();
});
test("registry rejects duplicate identity and missing admission evidence", () => {
  const input = sample();
  input.records.push({ ...input.records[0] });
  assert.equal(inspectRegistry(input).errors.length, 1);
  input.records = [{ ...input.records[0], course: 2 }];
  assert.equal(inspectRegistry(input).errors.length, 1);
});

test("официальная заявка привязана к одному personId; утверждённые лимиты открываются один раз", (t) => {
  const db = openStore();
  t.after(() => db.close());
  const input = sample();
  importRegistry(db, input, { apply: true });
  const admin = { id: "coordinator", role: "admin" },
    u = { id: "p1", role: "student" },
    policy = "Тестовая редакция 100К";
  command(db, admin, "initial-offer", {}, () =>
    mutate(db, admin, "offer", { people: ["p1"] }),
  );
  const activate = () =>
    command(db, u, "submit-policy", {}, () =>
      mutate(db, u, "accept", {}, policy),
    );
  assert.throws(activate, /сверка заявления/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ledger").get().n, 0);
  input.records[0].applicationRef = "TEST-FORM-01";
  importRegistry(db, input, { apply: true });
  activate();
  activate();
  assert.equal(
    db.prepare("SELECT policy FROM people WHERE id='p1'").get().policy,
    policy,
  );
  assert.equal(
    balances(db, "p1").reduce((n, x) => n + x.available, 0),
    100000,
  );
  const other = {
    ...input,
    records: [{ ...input.records[0], personId: "p2" }],
  };
  assert.throws(() => importRegistry(db, other, { apply: true }));
  assert.equal(
    db.prepare("SELECT COUNT(*) n FROM people WHERE id='p2'").get().n,
    0,
  );
});
