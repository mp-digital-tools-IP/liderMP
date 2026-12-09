import { test } from "node:test";
import assert from "node:assert/strict";
import {
  command,
  mutate,
  openStore,
  seed,
  snapshot,
  balances,
} from "../server/store.mjs";

const student = { id: "student-1", role: "student" };
const operator = { id: "operator-1", role: "operator", scope: ["career"] };
const mentor = { id: "mentor-1", role: "mentor" };
const date = "2030-01-15T12:00:00+03:00";
const later = "2030-01-16T12:00:00+03:00";
function setup(t) {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2030-01-14T08:00:00Z"),
  });
  const db = openStore();
  t.after(() => db.close());
  seed(db);
  let serial = 0;
  const run = (actor, action, body = {}, key = "test-step-" + ++serial) =>
    command(db, actor, key, { action, body }, () =>
      mutate(db, actor, action, body),
    );
  run(student, "accept");
  return { db, run };
}
function appoint(run, version = 1) {
  const { id } = run(student, "apply", { opportunity: "career", version });
  run(operator, "transition", { id, status: "ACCEPTED" });
  run(operator, "transition", { id, status: "SCHEDULED", slot: date });
  return id;
}

test("студент просит перенос, оператор сохраняет единственный резерв до оказания", (t) => {
  const { db, run } = setup(t);
  const id = appoint(run);
  const request = { id, kind: "RESCHEDULE", message: "Пара до 12 часов" };
  run(student, "request-change", request);
  assert.throws(() => run(student, "request-change", request), /уже получил/);
  assert.equal(snapshot(db, operator).applications[0].changeStatus, "OPEN");
  for (const status of ["NO_SHOW", "COMPLETED"])
    assert.throws(
      () => run(operator, "transition", { id, status, reason: "Тест" }),
      /после начала/,
    );
  run(operator, "transition", {
    id,
    status: "SCHEDULED",
    slot: later,
    reason: "Согласовали с участником",
  });
  const info = snapshot(db, student).applications[0];
  assert.equal(info.slot, "2030-01-16T09:00:00.000Z");
  assert.equal(info.changeStatus, "HANDLED");
  assert.equal(
    balances(db, student.id).find((x) => x.category === "career").reserved,
    5000,
  );
  t.mock.timers.setTime(Date.parse(later));
  const done = {
    id,
    status: "COMPLETED",
    outcome: "Разобрали резюме",
    nextStep: "Отправить новую версию",
  };
  run(operator, "transition", done, "receipt-key");
  run(operator, "transition", done, "receipt-key");
  assert.equal(snapshot(db, student).applications[0].nextStep, done.nextStep);
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) n FROM ledger WHERE application=? AND type='DEBIT'",
      )
      .get(id).n,
    1,
  );
});

test("поздняя отмена через оператора возвращает весь резерв", (t) => {
  const { db, run } = setup(t);
  const offer = db
    .prepare("SELECT * FROM opportunities WHERE id='career'")
    .get();
  run({ id: "admin", role: "admin" }, "opportunity", {
    ...offer,
    cancelHours: 24,
  });
  const id = appoint(run, 2);
  t.mock.timers.setTime(Date.parse(date) - 60000);
  assert.throws(
    () =>
      run(student, "transition", {
        id,
        status: "CANCELLED",
        reason: "Занятие",
      }),
    /отмена закрыта/,
  );
  run(student, "request-change", {
    id,
    kind: "CANCEL",
    message: "Прошу отменить",
  });
  run(operator, "transition", {
    id,
    status: "CANCELLED",
    reason: "По просьбе участника",
  });
  const x = balances(db, student.id).find((b) => b.category === "career");
  assert.deepEqual([x.available, x.reserved, x.spent], [10000, 0, 0]);
  assert.equal(snapshot(db, student).applications[0].changeStatus, "HANDLED");
});

test("встреча наставника исключает двойное назначение и публикует итог после начала", (t) => {
  const { db, run } = setup(t);
  const { id } = run(mentor, "meeting", {
    person: student.id,
    topic: "План семестра",
    date,
  });
  assert.throws(
    () =>
      run(mentor, "meeting", {
        person: "student-2",
        topic: "Выбор проекта",
        date,
      }),
    /уже назначена/,
  );
  assert.throws(() => run(mentor, "complete-meeting", { id }), /после начала/);
  const a = run(student, "apply", { opportunity: "career", version: 1 });
  run(operator, "transition", { id: a.id, status: "ACCEPTED" });
  assert.throws(
    () =>
      run(operator, "transition", {
        id: a.id,
        status: "SCHEDULED",
        slot: date,
      }),
    /уже назначена/,
  );
  run(mentor, "reschedule-meeting", {
    id,
    date: later,
    reason: "Обновилось расписание",
  });
  t.mock.timers.setTime(Date.parse(later));
  run(mentor, "complete-meeting", {
    id,
    outcome: "Выбран проект",
    nextStep: "Встретиться с куратором",
  });
  const meeting = snapshot(db, student).meetings.find((m) => m.id === id);
  assert.deepEqual(
    [meeting.status, meeting.outcome, meeting.nextStep],
    ["COMPLETED", "Выбран проект", "Встретиться с куратором"],
  );
  assert.equal(snapshot(db, operator).meetings.length, 0);
});
