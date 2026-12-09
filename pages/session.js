import { readState, writeState, ROLE_KEY } from "./storage.js";
import { demoAccount } from "../server/demo-data.mjs";
import { prepareDemo, demoStatus, changeDemo } from "../server/demo-state.mjs";
import {
  command,
  mutate,
  openStore,
  snapshot,
  fail,
} from "../server/store.mjs";
import { makeReport, operations } from "../server/reports.mjs";
import { initializeSqlite } from "./platform.mjs";

// This module replaces the HTTP transport in the GitHub Pages build only.
// There is no account, token, remote API, or shared database on this site.
export const setCsrf = () => {};
let opening;
function database() {
  return (opening ??= (async () => {
    await initializeSqlite();
    const db = openStore();
    prepareDemo(db);
    db.save();
    return db;
  })().catch((error) => {
    opening = undefined;
    throw error;
  }));
}
function account(key) {
  return demoAccount(key, true);
}
export async function authorizedFetch(path, options = {}) {
  const url = new URL(path, location.origin);
  const route = url.pathname;
  const method = options.method || "GET";
  const json = (data) => Response.json(data);
  try {
    if (route === "/auth/config")
      return json({
        mode: "demo",
        loginUrl: null,
        hasSession: !!account(readState(ROLE_KEY)),
      });
    if (route === "/demo/login" && method === "POST") {
      const user = account(JSON.parse(options.body).role);
      if (!user) fail(400, "Неизвестная роль");
      const db = await database();
      if (demoStatus(db).empty && user.role !== "admin")
        fail(
          409,
          "Учебные данные удалены. Войдите администратором и восстановите примеры в разделе «Контроль».",
        );
      writeState(ROLE_KEY, user.role);
      return json({ user, mode: "demo" });
    }
    const user = account(readState(ROLE_KEY));
    if (!user) fail(401, "Выберите роль");
    if (route === "/logout" && method === "POST") {
      writeState(ROLE_KEY, null);
      return json({ ok: true });
    }
    const db = await database();
    if (route === "/session") return json({ user, mode: "demo" });
    if (route === "/snapshot") {
      const view = snapshot(db, user);
      if (user.role === "admin") view.demo = demoStatus(db);
      return json(view);
    }
    if (route.startsWith("/commands/") && method === "POST") {
      if (demoStatus(db).empty)
        fail(409, "Сначала восстановите учебные данные в разделе «Контроль»");
      const action = route.slice("/commands/".length);
      const body = JSON.parse(options.body);
      const key = new Headers(options.headers).get("Idempotency-Key");
      const result = command(db, user, key, { action, body }, () =>
        mutate(db, user, action, body),
      );
      db.save();
      return json(result);
    }
    if (user.role !== "admin") fail(403, "Требуются права администратора");
    if (route === "/admin/demo-data" && method === "POST") {
      const result = changeDemo(db, user, JSON.parse(options.body));
      db.save();
      return json(result);
    }
    if (route === "/admin/operations") {
      return json(
        operations(db, {
          bitrix: false,
          sso: false,
          database: "SQLite в браузере",
        }),
      );
    }
    if (route === "/admin/report") {
      const { default: writeXlsxFile } =
        await import("write-excel-file/browser");
      const { contentType, csv, workbook } = makeReport(
        db,
        user,
        url,
        writeXlsxFile,
      );
      db.save();
      return new Response(csv ?? (await workbook.toBlob()), {
        headers: { "Content-Type": contentType },
      });
    }
    fail(404, "Раздел недоступен");
  } catch (error) {
    if (!error.status) console.error("Ошибка демонстрации", error);
    return Response.json(
      {
        error: error.status
          ? error.message
          : "Не удалось открыть учебные данные. Обновите страницу или начните демонстрацию заново.",
      },
      { status: error.status || 500 },
    );
  }
}
