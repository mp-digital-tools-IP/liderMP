import { parentPort, workerData } from "node:worker_threads";
import { openStore, mutate, command } from "../server/store.mjs";
const db = openStore(workerData.filename);
const u = { id: workerData.student, role: "student", scope: [] };
try {
  const result = command(db, u, "race-" + workerData.student, {}, () =>
    mutate(db, u, "apply", { opportunity: "career", version: 1 }),
  );
  parentPort.postMessage({ ok: true, id: result.id });
} catch (e) {
  parentPort.postMessage({ ok: false, status: e.status, error: e.message });
} finally {
  db.close();
}
