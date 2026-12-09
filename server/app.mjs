import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { createRemoteJWKSet, jwtVerify } from "jose";
import writeXlsxFile from "write-excel-file/node";
import { openStore, seed, snapshot, mutate, command, fail } from "./store.mjs";
import { demoAccount } from "./demo-data.mjs";
import {
  prepareDemo,
  changeDemo,
  isDemoDatabase,
  demoStatus,
} from "./demo-state.mjs";
import { operations, makeReport } from "./reports.mjs";
import { bitrixConfigured } from "./platform.mjs";
const same = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
export function createApp({
  db = openStore(),
  mode = "demo",
  managedDemo = false,
  inspectCrm = null,
  origin = "http://127.0.0.1:4173",
  host = "127.0.0.1",
  issuer,
  audience,
  jwks,
  roleBindings = {},
  staticRoot = resolve("dist/client"),
  keyResolver = null,
  policyReference = process.env.CLUB_POLICY_REFERENCE || "",
} = {}) {
  if (!["demo", "production"].includes(mode)) throw Error("Unknown APP_MODE");
  if (mode === "demo" && !["127.0.0.1", "::1", "localhost"].includes(host))
    throw Error("Demo must bind loopback");
  if (
    mode === "production" &&
    (!issuer ||
      !audience ||
      !jwks ||
      !Object.keys(roleBindings).length ||
      !origin.startsWith("https://"))
  )
    throw Error(
      "Production requires HTTPS origin, issuer, audience, JWKS and server-side role bindings",
    );
  if (
    mode === "production" &&
    (!jwks.startsWith("https://") || !issuer.startsWith("https://"))
  )
    throw Error("Production identity endpoints must use HTTPS");
  if (mode === "production" && (managedDemo || isDemoDatabase(db)))
    throw Error("Production cannot use a demo database");
  if (mode === "demo") {
    if (managedDemo) prepareDemo(db);
    else if (isDemoDatabase(db))
      throw Error("Open this database through the dedicated demo server");
    else seed(db);
  } else
    for (const [sub, binding] of Object.entries(roleBindings)) {
      if (
        !["mentor", "operator", "admin", "student"].includes(binding.role) ||
        typeof (binding.personId || sub) !== "string" ||
        !Array.isArray(binding.scope || [])
      )
        throw Error("Invalid role binding");
      if (binding.role !== "student")
        db.prepare(
          "INSERT INTO staff VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,role=excluded.role,scope=excluded.scope",
        ).run(
          binding.personId || sub,
          binding.name || sub,
          binding.role,
          JSON.stringify(binding.scope || []),
        );
    }
  const keySet =
    mode === "production"
      ? keyResolver || createRemoteJWKSet(new URL(jwks))
      : null;
  const sessions = new Map(),
    rates = new Map();
  let count = 0;
  function rate(req, identity) {
    const key = identity || req.socket.remoteAddress;
    const n = Date.now();
    const r = rates.get(key) || { since: n, count: 0 };
    if (n - r.since > 60000) {
      r.count = 0;
      r.since = n;
    }
    r.count++;
    rates.set(key, r);
    if (r.count > 300)
      fail(429, "Слишком много запросов. Повторите через минуту");
    if (++count % 500 === 0)
      for (const [k, v] of rates) if (n - v.since > 60000) rates.delete(k);
  }
  function demoCookie(req) {
    return (req.headers.cookie || "")
      .split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith("club_session="))
      ?.slice(13);
  }
  async function auth(req) {
    if (mode === "demo") {
      const cookie = demoCookie(req);
      const session = sessions.get(cookie);
      if (!session || session.expires < Date.now()) {
        sessions.delete(cookie);
        fail(401, "Выберите демонстрационную роль");
      }
      return session;
    }
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) fail(401, "Требуется вход через ЛК");
    let payload;
    try {
      ({ payload } = await jwtVerify(token, keySet, {
        issuer,
        audience,
        algorithms: ["RS256", "ES256"],
        requiredClaims: ["sub", "exp", "iat"],
        maxTokenAge: "1h",
      }));
    } catch {
      fail(401, "Сессия истекла или недействительна");
    }
    const binding = roleBindings[payload.sub];
    if (
      !binding ||
      !["student", "mentor", "operator", "admin"].includes(binding.role)
    )
      fail(403, "Доступ к Клубу не назначен");
    return {
      user: {
        role: binding.role,
        id: binding.personId || payload.sub,
        name: binding.name || "Участник",
        scope: binding.scope || [],
      },
      csrf: null,
    };
  }
  async function body(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 65536) fail(413, "Превышен размер запроса");
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString() || "{}");
    } catch {
      fail(400, "Некорректный JSON");
    }
  }
  function send(res, status, value, headers = {}) {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    });
    res.end(JSON.stringify(value));
  }
  const server = createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
    );
    try {
      if (
        req.method !== "GET" &&
        req.method !== "HEAD" &&
        req.headers.origin !== origin
      )
        fail(403, "Недопустимый источник запроса");
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname;
      if (mode === "demo") {
        const hostname = new URL("http://" + (req.headers.host || "invalid"))
          .hostname;
        if (!["127.0.0.1", "localhost", "[::1]"].includes(hostname))
          fail(
            403,
            "Демонстрационный режим доступен только на локальном адресе",
          );
      }
      if (path === "/api/health")
        return send(res, 200, {
          status: "ok",
          mode,
          service: "polytech-club",
          release: "0.2.0",
        });
      if (path === "/api/auth/config")
        return send(res, 200, {
          mode,
          hasSession:
            mode === "demo"
              ? (sessions.get(demoCookie(req))?.expires || 0) > Date.now()
              : undefined,
          loginUrl:
            mode === "production" ? process.env.SSO_LOGIN_URL || null : null,
        });
      if (
        req.method !== "GET" &&
        req.method !== "HEAD" &&
        req.headers.origin !== origin
      )
        fail(403, "Недопустимый источник запроса");
      if (path === "/api/demo/login" && req.method === "POST") {
        if (mode !== "demo") fail(404, "Маршрут недоступен");
        rate(req, "login:" + req.socket.remoteAddress);
        const b = await body(req);
        const user = demoAccount(b?.role, managedDemo);
        if (!user) fail(400, "Неизвестная роль");
        if (managedDemo && demoStatus(db).empty && user.role !== "admin")
          fail(
            409,
            "Учебные данные удалены. Войдите администратором и восстановите примеры в разделе «Контроль».",
          );
        for (const [k, s] of sessions)
          if (s.expires < Date.now()) sessions.delete(k);
        if (sessions.size > 1000) fail(429, "Слишком много сессий");
        const token = randomBytes(32).toString("hex"),
          csrf = randomBytes(24).toString("hex");
        sessions.set(token, { user, csrf, expires: Date.now() + 8 * 3600000 });
        return send(
          res,
          200,
          { user, csrf },
          {
            "Set-Cookie": `club_session=${token}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=28800`,
          },
        );
      }
      if (path.startsWith("/api/")) {
        const session = await auth(req),
          u = session.user;
        rate(req, "user:" + u.id);
        if (
          req.method !== "GET" &&
          mode === "demo" &&
          !same(req.headers["x-csrf-token"], session.csrf)
        )
          fail(403, "Обновите сессию: неверный CSRF-токен");
        if (path === "/api/session" && req.method === "GET")
          return send(res, 200, { user: u, csrf: session.csrf, mode });
        if (path === "/api/logout" && req.method === "POST") {
          const cookie = demoCookie(req);
          sessions.delete(cookie);
          return send(
            res,
            200,
            { ok: true },
            {
              "Set-Cookie":
                "club_session=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0",
            },
          );
        }
        if (path === "/api/snapshot" && req.method === "GET") {
          const view = snapshot(db, u, { mode, policyReference });
          if (managedDemo && u.role === "admin") view.demo = demoStatus(db);
          return send(res, 200, view);
        }
        if (path === "/api/admin/demo-data" && req.method === "POST") {
          if (mode !== "demo" || !managedDemo) fail(404, "Маршрут недоступен");
          const result = changeDemo(db, u, await body(req));
          for (const [k, v] of sessions) if (v !== session) sessions.delete(k);
          return send(res, 200, result);
        }
        if (path === "/api/admin/bitrix/check" && req.method === "POST") {
          if (u.role !== "admin") fail(403, "Требуются права администратора");
          if (mode !== "production" || !inspectCrm)
            fail(403, "Доступно только на сервере университета");
          return send(res, 200, await inspectCrm());
        }
        if (path === "/api/admin/operations" && req.method === "GET") {
          if (u.role !== "admin") fail(403, "Нет доступа");
          return send(
            res,
            200,
            operations(db, {
              bitrix: mode === "production" && bitrixConfigured(),
              sso: mode === "production",
              database: "SQLite (пилот)",
            }),
          );
        }
        if (path === "/api/admin/report" && req.method === "GET") {
          if (u.role !== "admin") fail(403, "Нет права на выгрузку");
          const { format, contentType, csv, workbook } = makeReport(
            db,
            u,
            url,
            writeXlsxFile,
          );
          res.setHeader("Cache-Control", "no-store");
          res.setHeader(
            "Content-Disposition",
            'attachment; filename="club-report.' + format + '"',
          );
          res.setHeader("Content-Type", contentType);
          return res.end(csv ?? (await workbook.toBuffer()));
        }
        if (path.startsWith("/api/commands/") && req.method === "POST") {
          if (managedDemo && demoStatus(db).empty)
            fail(
              409,
              "Сначала восстановите учебные данные в разделе «Контроль»",
            );
          const action = path.slice("/api/commands/".length);
          if (
            mode === "production" &&
            action === "accept" &&
            (!policyReference.trim() ||
              policyReference === "draft-order-v2-2026")
          )
            fail(
              409,
              "Приём вступлений откроется после утверждения условий Клуба",
            );
          const b = await body(req);
          if (!b || Array.isArray(b) || typeof b !== "object")
            fail(400, "Ожидается объект JSON");
          const result = command(
            db,
            u,
            req.headers["idempotency-key"],
            { action, body: b },
            () =>
              mutate(
                db,
                u,
                action,
                b,
                mode === "production" ? policyReference : undefined,
              ),
          );
          return send(res, 200, result);
        }
        fail(404, "API не найден");
      }
      if (req.method !== "GET" && req.method !== "HEAD")
        fail(405, "Метод недоступен");
      const decoded = decodeURIComponent(path);
      const target = resolve(staticRoot, "." + decoded);
      if (target !== staticRoot && !target.startsWith(staticRoot + sep))
        fail(403, "Недопустимый путь");
      let file = target;
      if (!extname(file)) file = resolve(staticRoot, "index.html");
      if (!existsSync(file)) fail(404, "Файл не найден. Соберите клиент");
      const mime =
        {
          ".html": "text/html; charset=utf-8",
          ".js": "text/javascript; charset=utf-8",
          ".css": "text/css; charset=utf-8",
          ".png": "image/png",
          ".webp": "image/webp",
          ".svg": "image/svg+xml",
          ".ico": "image/x-icon",
        }[extname(file)] || "application/octet-stream";
      res.writeHead(200, {
        "Content-Type": mime,
        "Cache-Control":
          extname(file) === ".html" ? "no-cache" : "public, max-age=3600",
      });
      res.end(req.method === "HEAD" ? undefined : readFileSync(file));
    } catch (e) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const status = e.status || 500;
      send(res, status, {
        error: status === 500 ? "Внутренняя ошибка сервера" : e.message,
      });
      if (status === 500) console.error("Request failed:", e.code || e.name);
    }
  });
  return { server, db };
}
