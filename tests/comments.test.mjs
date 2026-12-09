import { test } from "node:test";
import assert from "node:assert/strict";
import {
  openStore,
  seed,
  command,
  mutate,
  snapshot,
} from "../server/store.mjs";
let seq = 0;
const run = (db, u, a, b) =>
  command(db, u, "comment-case-" + ++seq, { a, b }, () => mutate(db, u, a, b));
const mentor = { id: "mentor-1", role: "mentor", scope: [] },
  student = { id: "student-2", role: "student", scope: [] };
test("comment edits preserve revisions; deletion hides current view but retains history", () => {
  const db = openStore();
  seed(db);
  const c = run(db, mentor, "comment", {
    person: "student-2",
    visibility: "STUDENT_VISIBLE",
    text: "First",
  });
  run(db, mentor, "edit-comment", { id: c.id, text: "Second" });
  assert.equal(snapshot(db, student).comments[0].text, "Second");
  run(db, mentor, "delete-comment", { id: c.id, reason: "Wrong entry" });
  assert.equal(snapshot(db, student).comments.length, 0);
  assert.equal(
    db
      .prepare("SELECT COUNT(*) n FROM comment_revisions WHERE comment=?")
      .get(c.id).n,
    3,
  );
  assert.equal(
    db
      .prepare(
        "SELECT text FROM comment_revisions WHERE comment=? AND revision=1",
      )
      .get(c.id).text,
    "First",
  );
  assert.throws(
    () => run(db, student, "edit-comment", { id: c.id, text: "No" }),
    /автор/,
  );
  db.close();
});
test("former mentor cannot complete previously planned meeting after reassignment", () => {
  const db = openStore();
  seed(db);
  const m = run(db, mentor, "meeting", {
    person: "student-2",
    date: "2028-01-15T12:00:00+03:00",
    topic: "Next steps",
  });
  db.prepare("UPDATE people SET mentor='mentor-2' WHERE id='student-2'").run();
  assert.throws(
    () => run(db, mentor, "complete-meeting", { id: m.id }),
    /доступ/,
  );
  db.close();
});
test("public comments notify their student; internal comments never disclose text in notification", () => {
  const db = openStore();
  seed(db);
  run(db, mentor, "comment", {
    person: "student-2",
    visibility: "INTERNAL",
    text: "INTERNAL SECRET",
  });
  run(db, mentor, "comment", {
    person: "student-2",
    visibility: "STUDENT_VISIBLE",
    text: "Public advice",
  });
  const n = snapshot(db, student).notifications;
  assert.equal(n.length, 1);
  assert.equal(JSON.stringify(n).includes("INTERNAL SECRET"), false);
  assert.equal(
    snapshot(db, { ...student, id: "student-8" }).notifications.length,
    0,
  );
  run(db, student, "read-notification", { id: n[0].id });
  assert.equal(snapshot(db, student).notifications[0].read, 1);
  db.close();
});
