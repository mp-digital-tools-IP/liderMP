import { test } from "node:test";
import assert from "node:assert/strict";
import {
  openStore,
  seed,
  mutate,
  command,
  balances,
  snapshot,
} from "../server/store.mjs";
const admin = { id: "admin-1", role: "admin", scope: [] },
  student = { id: "student-1", role: "student", scope: [] },
  operator = { id: "operator-1", role: "operator", scope: ["career"] };
let n = 0;
const run = (db, u, a, b) =>
  command(db, u, "options-key-" + ++n, { a, b }, () => mutate(db, u, a, b));
function fixture() {
  const db = openStore();
  seed(db);
  run(db, student, "accept", {});
  return db;
}
function update(db, opts) {
  const o = db.prepare("SELECT * FROM opportunities WHERE id='career'").get();
  run(db, admin, "opportunity", { ...o, ...opts });
  return o.version + 1;
}
test("closed availability and faculty rules checked on server", () => {
  const db = fixture();
  let version = update(db, { availableTo: "2020-01-01T10:00:00+03:00" });
  assert.throws(
    () => run(db, student, "apply", { opportunity: "career", version }),
    /окна/,
  );
  version = update(db, { faculties: ["Other faculty"] });
  assert.throws(
    () => run(db, student, "apply", { opportunity: "career", version }),
    /факультету/,
  );
  db.close();
});
test("required question validated and preserved in application snapshot", () => {
  const db = fixture();
  const version = update(db, {
    questionLabel: "Цель консультации",
    questionRequired: true,
  });
  assert.throws(
    () => run(db, student, "apply", { opportunity: "career", version }),
    /вопрос/,
  );
  const a = run(db, student, "apply", {
    opportunity: "career",
    version,
    answer: "Стажировка",
  });
  update(db, { questionLabel: "Другой вопрос" });
  const saved = snapshot(db, student).applications.find((x) => x.id === a.id);
  assert.equal(saved.answer, "Стажировка");
  assert.equal(saved.terms.config.questionLabel, "Цель консультации");
  db.close();
});
test("no-show uses the original policy, not later opportunity edits", (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2027-12-31T07:00:00Z"),
  });
  const db = fixture();
  const version = update(db, { noShowPolicy: "DEBIT" });
  const a = run(db, student, "apply", { opportunity: "career", version });
  run(db, operator, "transition", { id: a.id, status: "ACCEPTED" });
  run(db, operator, "transition", {
    id: a.id,
    status: "SCHEDULED",
    slot: "2028-01-01T10:00:00+03:00",
  });
  update(db, { noShowPolicy: "RELEASE" });
  t.mock.timers.tick(86400000);
  run(db, operator, "transition", {
    id: a.id,
    status: "NO_SHOW",
    reason: "Участник не пришёл",
  });
  assert.equal(
    balances(db, student.id).find((x) => x.category === "career").spent,
    5000,
  );
  db.close();
});
test("repeat service allowed within balance; per-member cap prevents extra request", (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2027-12-31T07:00:00Z"),
  });
  const db = fixture();
  const version = update(db, { perMemberLimit: 1 });
  const a = run(db, student, "apply", { opportunity: "career", version });
  run(db, operator, "transition", { id: a.id, status: "ACCEPTED" });
  run(db, operator, "transition", {
    id: a.id,
    status: "SCHEDULED",
    slot: "2028-01-01T10:00:00+03:00",
  });
  t.mock.timers.tick(86400000);
  run(db, operator, "transition", { id: a.id, status: "COMPLETED" });
  assert.throws(
    () => run(db, student, "apply", { opportunity: "career", version }),
    /лимит заявок/,
  );
  db.close();
});
