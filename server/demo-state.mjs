import { fail, seed } from "./store.mjs";
import { addExamples } from "./demo-data.mjs";
import { addCatalog } from "./demo-catalog.mjs";

// Only the portable demo and Pages opt into this lifecycle, never the API with SSO.
// The marker must be present before synthetic rows are created. An arbitrary
// unmarked database containing user records cannot become a demo by configuration.
const tables = [
  "service_results",
  "service_requests",
  "comment_revisions",
  "comments",
  "notifications",
  "mentorship_history",
  "anomalies",
  "meetings",
  "application_answers",
  "application_terms",
  "opportunity_config",
  "opportunity_versions",
  "crm_links",
  "outbox",
  "official_requests",
  "ledger",
  "applications",
  "opportunities",
  "people",
  "staff",
  "audit",
  "commands",
];
export function isDemoDatabase(db) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='club_demo_state'",
    )
    .get();
}
export function demoStatus(db) {
  if (!isDemoDatabase(db)) return null;
  const marker = db.prepare("SELECT * FROM club_demo_state WHERE id=1").get();
  if (!marker || marker.owner !== "liderMP-sandbox")
    fail(409, "Неизвестный формат учебной базы");
  return { empty: marker.state === "empty", version: marker.version };
}
export function prepareDemo(db) {
  if (!isDemoDatabase(db)) {
    if (
      tables.some((table) =>
        db.prepare("SELECT 1 FROM " + table + " LIMIT 1").get(),
      )
    )
      throw Error("Use a new empty database for the demonstration");
    db.exec(
      "CREATE TABLE club_demo_state(id INTEGER PRIMARY KEY CHECK(id=1),owner TEXT NOT NULL,state TEXT NOT NULL,version INTEGER NOT NULL); INSERT INTO club_demo_state VALUES(1,'liderMP-sandbox','initializing',1);",
    );
  }
  const state = db
    .prepare("SELECT state FROM club_demo_state WHERE id=1")
    .get();
  demoStatus(db);
  if (state.state === "initializing") {
    seed(db);
    addExamples(db);
    addCatalog(db);
    db.exec("UPDATE club_demo_state SET state='ready' WHERE id=1");
  }
  return demoStatus(db);
}
export function changeDemo(db, actor, { action, version, confirm } = {}) {
  if (actor?.role !== "admin" || actor.id !== "admin-1")
    fail(403, "Только администратор демонстрации");
  const marker = demoStatus(db);
  if (!marker || marker.version !== version)
    fail(409, "Обновите страницу для проверки состояния демонстрации");
  if (confirm !== true || !["clear", "restore"].includes(action))
    fail(400, "Подтвердите действие с учебными записями");
  if (action === "restore") {
    if (!marker.empty) fail(409, "Примеры уже загружены");
    db.exec(
      "UPDATE club_demo_state SET state='initializing',version=version+1 WHERE id=1",
    );
    return prepareDemo(db);
  }
  if (marker.empty) fail(409, "Учебная база уже пуста");
  db.exec("PRAGMA secure_delete=ON; BEGIN IMMEDIATE");
  try {
    const ids = new Set(
      Array.from({ length: 16 }, (_, i) => "student-" + (i + 1)),
    );
    if (
      db
        .prepare(
          "SELECT 1 FROM official_requests UNION ALL SELECT 1 FROM crm_links LIMIT 1",
        )
        .get() ||
      db
        .prepare("SELECT id FROM people")
        .all()
        .some((p) => !ids.has(p.id)) ||
      db
        .prepare("SELECT id FROM staff")
        .all()
        .some((p) => !/^mentor-[1-5]$/.test(p.id))
    )
      fail(409, "Есть записи вне демонстрации. Удаление недоступно");
    // Rebuild the fixture ledger as one transaction, preserving the original
    // immutability rule. No row-level ledger edit is exposed by the portal.
    const rule = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type='trigger' AND name='immutable_ledger_delete'",
      )
      .get();
    if (!rule?.sql) throw Error("Ledger protection is missing");
    db.exec("DROP TRIGGER immutable_ledger_delete");
    for (const table of tables) db.exec("DELETE FROM " + table);
    db.exec(rule.sql);
    db.exec(
      "UPDATE club_demo_state SET state='empty',version=version+1 WHERE id=1; COMMIT",
    );
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return demoStatus(db);
}
