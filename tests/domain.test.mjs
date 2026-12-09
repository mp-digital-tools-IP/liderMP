import { test } from "node:test";
import assert from "node:assert/strict";
import {
  openStore,
  mutate,
  command,
  balances,
  eligible,
  snapshot,
} from "../server/store.mjs";
import { seed } from "../server/store.mjs";
const admin = { id: "admin-1", role: "admin", scope: [] },
  student = { id: "student-1", role: "student", scope: [] },
  operator = { id: "operator-1", role: "operator", scope: ["career"] },
  mentor = { id: "mentor-1", role: "mentor", scope: [] };
function fixture() {
  const db = openStore();
  seed(db);
  return db;
}
let seq = 0;
const run = (db, u, a, b, key = `test-key-${++seq}`) =>
  command(db, u, key, { action: a, ...b }, () => mutate(db, u, a, b));
test("предметный критерий: средний балл не заменяет профильные предметы", () => {
  assert.equal(eligible({ verified: 1, math: 84, physics: 100 }), false);
  assert.equal(eligible({ verified: 1, math: 85, informatics: 85 }), true);
  assert.equal(eligible({ verified: 0, math: 100, physics: 100 }), false);
  assert.equal(eligible({ verified: 1, olympiad: 1 }), true);
});
test("вступление идемпотентно; пять отдельных лимитов", () => {
  const db = fixture();
  run(db, student, "accept", {}, "accept-key");
  run(db, student, "accept", {}, "accept-key");
  run(db, student, "accept", {});
  assert.equal(
    balances(db, student.id).reduce((a, b) => a + b.available, 0),
    100000,
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) n FROM ledger WHERE person=?").get(student.id)
      .n,
    5,
  );
  db.close();
});
test("заявка резервирует, оператор завершает без двойного списания", (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2027-01-14T07:00:00Z"),
  });
  const db = fixture();
  run(db, student, "accept", {});
  const a = run(
    db,
    student,
    "apply",
    { opportunity: "career", version: 1 },
    "apply-key",
  );
  assert.equal(
    balances(db, student.id).find((x) => x.category === "career").reserved,
    5000,
  );
  assert.equal(
    run(
      db,
      student,
      "apply",
      { opportunity: "career", version: 1 },
      "apply-key",
    ).id,
    a.id,
  );
  run(db, operator, "transition", { id: a.id, status: "ACCEPTED" });
  run(db, operator, "transition", {
    id: a.id,
    status: "SCHEDULED",
    slot: "2027-01-15T10:00:00+03:00",
  });
  t.mock.timers.tick(86400000);
  run(
    db,
    operator,
    "transition",
    { id: a.id, status: "COMPLETED" },
    "complete-key",
  );
  run(
    db,
    operator,
    "transition",
    { id: a.id, status: "COMPLETED" },
    "complete-key",
  );
  assert.throws(
    () => run(db, operator, "transition", { id: a.id, status: "COMPLETED" }),
    /переход/,
  );
  const b = balances(db, student.id).find((x) => x.category === "career");
  assert.equal(b.spent, 5000);
  assert.equal(b.reserved, 0);
  assert.equal(b.available, 5000);
  db.close();
});
test("отмена возвращает только свой резерв; запись ledger неизменяема", () => {
  const db = fixture();
  run(db, student, "accept", {});
  const a = run(db, student, "apply", { opportunity: "career", version: 1 });
  run(db, student, "transition", {
    id: a.id,
    status: "CANCELLED",
    reason: "Изменились планы",
  });
  assert.equal(
    balances(db, student.id).find((x) => x.category === "career").available,
    10000,
  );
  assert.throws(() => db.exec("DELETE FROM ledger"), /immutable/);
  db.close();
});
test("нет переноса между направлениями и обхода квоты", () => {
  const db = fixture();
  run(db, student, "accept", {});
  db.prepare("UPDATE opportunities SET cost=11000 WHERE id='career'").run();
  assert.throws(
    () => run(db, student, "apply", { opportunity: "career", version: 1 }),
    /Недостаточно/,
  );
  db.prepare(
    "UPDATE opportunities SET cost=5000,quota=0 WHERE id='career'",
  ).run();
  assert.throws(
    () => run(db, student, "apply", { opportunity: "career", version: 1 }),
    /мест/,
  );
  assert.equal(db.prepare("SELECT COUNT(*) n FROM applications").get().n, 0);
  db.close();
});
test("цена snapshot не изменяется после обновления карточки", () => {
  const db = fixture();
  run(db, student, "accept", {});
  const a = run(db, student, "apply", { opportunity: "career", version: 1 });
  const o = db.prepare("SELECT * FROM opportunities WHERE id='career'").get();
  run(db, admin, "opportunity", { ...o, cost: 7000 });
  assert.equal(
    db.prepare("SELECT cost FROM applications WHERE id=?").get(a.id).cost,
    5000,
  );
  assert.throws(
    () =>
      run(db, { ...student, id: "student-2" }, "apply", {
        opportunity: "career",
        version: 1,
      }),
    /Условия/,
  );
  db.close();
});
test("серверные права: scope оператора, назначение наставника, скрытые комментарии", () => {
  const db = fixture();
  run(db, student, "accept", {});
  run(db, mentor, "comment", {
    person: "student-2",
    visibility: "INTERNAL",
    text: "Служебное",
  });
  run(db, mentor, "comment", {
    person: "student-2",
    visibility: "STUDENT_VISIBLE",
    text: "Видно студенту",
  });
  assert.equal(
    snapshot(db, { ...student, id: "student-2" }).comments.length,
    1,
  );
  assert.throws(
    () =>
      run(db, { ...mentor, id: "mentor-2" }, "comment", {
        person: "student-2",
        visibility: "INTERNAL",
        text: "нет",
      }),
    /доступ/,
  );
  const a = run(db, student, "apply", { opportunity: "dpo", version: 1 });
  assert.throws(
    () => run(db, operator, "transition", { id: a.id, status: "ACCEPTED" }),
    /доступ/,
  );
  assert.throws(
    () => run(db, student, "offer", { people: ["student-3"] }),
    /администратора/,
  );
  assert.equal(snapshot(db, operator).ledger.length, 0);
  db.close();
});
test("повтор ключа с другим телом отклоняется", () => {
  const db = fixture();
  run(db, student, "accept", {}, "reuse-key");
  assert.throws(() => run(db, student, "decline", {}, "reuse-key"), /Ключ/);
  db.close();
});
test("сверка согласует резерв и выявляет расхождения", () => {
  const db = fixture();
  run(db, student, "accept", {});
  assert.equal(run(db, admin, "reconcile", {}).issues.length, 0);
  db.prepare(
    "INSERT INTO ledger VALUES('bad','student-1','career','ADJUSTMENT',0,1,0,NULL,'test','admin-1','2026-12-01')",
  ).run();
  assert.equal(run(db, admin, "reconcile", {}).issues.length, 1);
  db.close();
});
