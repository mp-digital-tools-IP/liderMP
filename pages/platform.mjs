import initSqlJs from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm-browser.wasm?url";
import { readState, writeState, DB_KEY } from "./storage.js";

// Only this build runs the shared domain logic against a private in-tab SQLite database.
let SQL;
export async function initializeSqlite() {
  SQL = await initSqlJs({ locateFile: () => wasmUrl });
}
export const randomUUID = () => crypto.randomUUID();
export const bitrixConfigured = () => false;
// No server-side secrets or external clients. Exact equality suffices for demo retries.
export const commandFingerprint = (payload) => JSON.stringify(payload);

function decode(data) {
  return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
}
function encode(data) {
  const chunks = [];
  for (let i = 0; i < data.length; i += 8192) {
    chunks.push(String.fromCharCode(...data.subarray(i, i + 8192)));
  }
  return btoa(chunks.join(""));
}

export function createDatabase(filename) {
  if (filename !== ":memory:") throw Error("Доступна только учебная база");
  const saved = readState(DB_KEY);
  const db = new SQL.Database(saved ? decode(saved) : undefined);
  return {
    exec: (sql) => db.run(sql),
    prepare(sql) {
      function query(values, first) {
        const statement = db.prepare(sql);
        try {
          statement.bind(values);
          const result = [];
          while (statement.step()) {
            const row = statement.getAsObject();
            if (first) return row;
            result.push(row);
          }
          return first ? undefined : result;
        } finally {
          statement.free();
        }
      }
      return {
        all: (...values) => query(values, false),
        get: (...values) => query(values, true),
        run: (...values) => db.run(sql, values),
      };
    },
    save() {
      const bytes = db.export();
      // sql.js reopens the connection on export and resets connection pragmas.
      db.run("PRAGMA foreign_keys = ON");
      writeState(DB_KEY, encode(bytes));
    },
  };
}
