import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore, eligible, audit, enqueue } from "./store.mjs";
export function inspectRegistry(input) {
  const errors = [],
    rows = [],
    seen = new Set(),
    references = new Set();
  if (
    !input ||
    !Array.isArray(input.records) ||
    input.records.length > 10000 ||
    !input.records.length
  )
    throw Error("Registry must contain 1-10000 records");
  if (
    typeof input.source !== "string" ||
    !input.source.trim() ||
    typeof input.verifiedBy !== "string" ||
    !input.verifiedBy.trim() ||
    !/^20\d{2}\/20\d{2}$/.test(input.academicYear || "") ||
    !Number.isFinite(Date.parse(input.verifiedAt))
  )
    throw Error(
      "Registry requires source, verifiedBy, verifiedAt and academicYear",
    );
  for (const [row, r] of input.records.entries()) {
    try {
      for (const k of ["personId", "name", "faculty", "group"])
        if (typeof r[k] !== "string" || !r[k].trim() || r[k].length > 200)
          throw Error("Invalid " + k);
      const personId = r.personId.trim();
      if (seen.has(personId)) throw Error("Duplicate personId");
      seen.add(personId);
      let applicationRef = null;
      if (r.applicationRef != null) {
        if (
          typeof r.applicationRef !== "string" ||
          !r.applicationRef.trim() ||
          r.applicationRef.length > 200 ||
          r.verified !== true
        )
          throw Error("Verified application reference required");
        applicationRef = r.applicationRef.trim();
        if (references.has(applicationRef))
          throw Error("Duplicate application reference");
        references.add(applicationRef);
      }
      if (
        r.course !== 1 ||
        r.admitted !== true ||
        !["bachelor", "specialist"].includes(r.programLevel)
      )
        throw Error(
          "Admission and first-course bachelor/specialist evidence required",
        );
      for (const k of ["math", "physics", "informatics"])
        if (r[k] != null && (!Number.isInteger(r[k]) || r[k] < 0 || r[k] > 100))
          throw Error("Invalid subject score");
      if (
        typeof r.olympiad !== "boolean" ||
        (r.olympiad &&
          !["math", "physics", "informatics"].includes(r.olympiadSubject))
      )
        throw Error("Olympiad subject evidence required");
      const prepared = {
        id: personId,
        applicationRef,
        name: r.name.trim(),
        faculty: r.faculty.trim(),
        grp: r.group.trim(),
        math: r.math || 0,
        physics: r.physics || 0,
        informatics: r.informatics || 0,
        olympiad: r.olympiad ? 1 : 0,
        verified: r.verified === true ? 1 : 0,
      };
      rows.push(prepared);
    } catch (e) {
      errors.push({ row: row + 1, error: e.message });
    }
  }
  return {
    rows,
    errors,
    total: input.records.length,
    eligible: rows.filter(eligible).length,
  };
}
export function importRegistry(db, input, { apply = false } = {}) {
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='club_demo_state'",
      )
      .get()
  )
    throw Error("Registry import is disabled for demo databases");
  const preview = inspectRegistry(input);
  if (!apply)
    return {
      total: preview.total,
      eligible: preview.eligible,
      errors: preview.errors,
      applied: false,
    };
  if (preview.errors.length)
    throw Error("Resolve all registry errors before apply");
  db.exec(
    "CREATE TABLE IF NOT EXISTS registry_imports(id INTEGER PRIMARY KEY,source TEXT NOT NULL,verifiedBy TEXT NOT NULL,verifiedAt TEXT NOT NULL,academicYear TEXT NOT NULL,count INTEGER NOT NULL,created TEXT NOT NULL)",
  );
  db.exec("BEGIN IMMEDIATE");
  try {
    let created = 0,
      updated = 0;
    for (const p of preview.rows) {
      const existing = db
        .prepare("SELECT status FROM people WHERE id=?")
        .get(p.id);
      if (existing) {
        db.prepare(
          "UPDATE people SET name=?,faculty=?,grp=?,math=?,physics=?,informatics=?,olympiad=?,verified=? WHERE id=?",
        ).run(
          p.name,
          p.faculty,
          p.grp,
          p.math,
          p.physics,
          p.informatics,
          p.olympiad,
          p.verified,
          p.id,
        );
        updated++;
      } else {
        db.prepare(
          "INSERT INTO people VALUES(?,?,?,?,?,?,?,?,?,'ELIGIBLE',NULL,NULL)",
        ).run(
          p.id,
          p.name,
          p.faculty,
          p.grp,
          p.math,
          p.physics,
          p.informatics,
          p.olympiad,
          p.verified,
        );
        created++;
      }
      if (p.applicationRef) {
        const existingReference = db
          .prepare("SELECT reference FROM official_requests WHERE person=?")
          .get(p.id);
        if (
          existingReference &&
          existingReference.reference !== p.applicationRef
        )
          throw Error(
            "Official application reference changed; reconcile the registry before import",
          );
        db.prepare(
          "INSERT INTO official_requests VALUES(?,?,?,?) ON CONFLICT(person) DO UPDATE SET verifiedBy=excluded.verifiedBy,verifiedAt=excluded.verifiedAt",
        ).run(p.id, p.applicationRef, input.verifiedBy, input.verifiedAt);
      }
      enqueue(db, "member", p.id, { registryImport: true });
    }
    const result = db
      .prepare(
        "INSERT INTO registry_imports(source,verifiedBy,verifiedAt,academicYear,count,created) VALUES(?,?,?,?,?,?)",
      )
      .run(
        input.source,
        input.verifiedBy,
        input.verifiedAt,
        input.academicYear,
        preview.total,
        new Date().toISOString(),
      );
    audit(
      db,
      { id: "registry-import" },
      "registry.import",
      String(result.lastInsertRowid),
      {
        created,
        updated,
        source: input.source,
        academicYear: input.academicYear,
      },
    );
    db.exec("COMMIT");
    return { created, updated, eligible: preview.eligible, applied: true };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const filename = process.argv[2];
  if (!filename) {
    console.error(
      "Usage: node server/import.mjs registry.json [--apply]. Default is read-only preview.",
    );
    process.exitCode = 2;
  } else {
    try {
      const input = JSON.parse(readFileSync(filename, "utf8"));
      const apply = process.argv.includes("--apply");
      const db = openStore(
        apply
          ? process.env.DATABASE_PATH || resolve("data/club.sqlite")
          : ":memory:",
      );
      console.log(
        JSON.stringify(
          importRegistry(db, input, {
            apply,
          }),
        ),
      );
      db.close();
    } catch (e) {
      console.error("Registry import failed:", e.message);
      process.exitCode = 1;
    }
  }
}
