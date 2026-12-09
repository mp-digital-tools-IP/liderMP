import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { Worker } from "node:worker_threads";
import {
  openStore,
  seed,
  mutate,
  command,
  balances,
} from "../server/store.mjs";
function cleanup(dir) {
  const target = resolve(dir),
    root = resolve(tmpdir());
  assert.ok(target.startsWith(root + sep));
  assert.ok(target.includes("club-test-"));
  rmSync(target, { recursive: true, force: true });
}
test("operations survive closing and reopening the database", () => {
  const dir = mkdtempSync(join(tmpdir(), "club-test-"));
  const filename = join(dir, "club.sqlite");
  let db = openStore(filename);
  try {
    seed(db);
    const u = { id: "student-1", role: "student", scope: [] };
    command(db, u, "persist-accept", {}, () => mutate(db, u, "accept", {}));
    const result = command(db, u, "persist-apply", {}, () =>
      mutate(db, u, "apply", { opportunity: "career", version: 1 }),
    );
    db.close();
    db = openStore(filename);
    assert.equal(
      db.prepare("SELECT status FROM applications WHERE id=?").get(result.id)
        .status,
      "SUBMITTED",
    );
    assert.equal(
      balances(db, u.id).find((x) => x.category === "career").reserved,
      5000,
    );
    const repeat = command(db, u, "persist-apply", {}, () => {
      throw Error("must not execute");
    });
    assert.equal(repeat.id, result.id);
  } finally {
    db.close();
    cleanup(dir);
  }
});
test("two independent workers competing for the last place cannot oversell", async () => {
  const dir = mkdtempSync(join(tmpdir(), "club-test-"));
  const filename = join(dir, "club.sqlite");
  const db = openStore(filename);
  try {
    seed(db);
    const u = { id: "student-1", role: "student", scope: [] };
    command(db, u, "concurrent-accept", {}, () => mutate(db, u, "accept", {}));
    db.prepare("UPDATE opportunities SET quota=1 WHERE id='career'").run();
    const launch = (student) =>
      new Promise((resolve, reject) => {
        const w = new Worker(new URL("./race-worker.mjs", import.meta.url), {
          workerData: { filename, student },
        });
        w.once("message", resolve);
        w.once("error", reject);
      });
    const results = await Promise.all([
      launch("student-1"),
      launch("student-2"),
    ]);
    assert.equal(results.filter((x) => x.ok).length, 1);
    assert.equal(results.find((x) => !x.ok).status, 409);
    assert.equal(
      db
        .prepare(
          "SELECT COUNT(*) n FROM applications WHERE opportunity='career'",
        )
        .get().n,
      1,
    );
    assert.equal(
      db
        .prepare("SELECT SUM(reserved) n FROM ledger WHERE category='career'")
        .get().n,
      5000,
    );
  } finally {
    db.close();
    cleanup(dir);
  }
});
