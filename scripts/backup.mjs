import { DatabaseSync, backup } from "node:sqlite";
import { resolve, dirname } from "node:path";
import { existsSync, mkdirSync, openSync, closeSync } from "node:fs";

const source = resolve(process.env.DATABASE_PATH || "data/club.sqlite");
const target = process.argv[2] && resolve(process.argv[2]);
if (!target || target === source || !existsSync(source)) {
  console.error("Укажите имеющуюся исходную БД и новый путь для копии.");
  process.exitCode = 2;
} else {
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    mkdirSync(dirname(target), { recursive: true });
    // Reserve a new path exclusively, including when two backup jobs start together.
    closeSync(openSync(target, "wx", 0o600));
    await backup(db, target);
    const restored = new DatabaseSync(target, { readOnly: true });
    try {
      if (
        restored.prepare("PRAGMA integrity_check").get().integrity_check !==
        "ok"
      )
        throw Error("Проверка целостности завершилась ошибкой");
      const { count } = restored
        .prepare("SELECT COUNT(*) count FROM ledger")
        .get();
      console.log(JSON.stringify({ status: "VERIFIED", ledgerRows: count }));
    } finally {
      restored.close();
    }
  } catch (e) {
    console.error("Копия не подтверждена:", e.code || e.message);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}
