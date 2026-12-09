import { DatabaseSync } from "node:sqlite";
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export { randomUUID };
export const bitrixConfigured = () =>
  Boolean(process.env.BITRIX_WEBHOOK_URL && process.env.BITRIX_MAPPING_FILE);
export function createDatabase(filename) {
  if (filename !== ":memory:")
    mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  return db;
}
export function commandFingerprint(payload) {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
