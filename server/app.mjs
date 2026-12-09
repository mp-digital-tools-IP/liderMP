import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
import { createRemoteJWKSet, jwtVerify } from "jose";
import writeXlsxFile from "write-excel-file/node";
import {
  openStore,
  seed,
  snapshot,
  mutate,
  command,
  audit,
  fail,
} from "./store.mjs";
const DEMO_USERS = {
  student: {
    id: "student-1",
    name: "Александра Демонстрационная",
    role: "student",
    scope: [],
  },
  mentor: {
    id: "mentor-1",
    name: "Елена Примерова",
    role: "mentor",
    scope: [],
  },
  operator: {
    id: "operator-1",
    name: "Оператор карьерного центра",
    role: "operator",
    scope: ["career"],
  },
  admin: {
    id: "admin-1",
    name: "Администратор Клуба",
    role: "admin",
    scope: [],
  },
};
const same = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
function safeCell(v) {
  const s = String(v ?? "");
  if (typeof v === "number") return Number.isFinite(v) ? s : "";
  return /^[\s]*[=+\-@]|^[\t\r\n]/.test(s) ? "'" + s : s;
}
export function createApp({
  db = openStore(),
  mode = "demo",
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
  if (mode === "demo") seed(db);
  else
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
  async function auth(req) {
    if (mode === "demo") {
      const cookie = (req.headers.cookie || "")
        .split(";")
        .map((x) => x.trim())
        .find((x) => x.startsWith("club_session="))
        ?.slice(13);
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
        const user =
          typeof b?.role === "string" && Object.hasOwn(DEMO_USERS, b.role)
            ? DEMO_USERS[b.role]
            : null;
        if (!user) fail(400, "Неизвестная роль");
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
          const cookie = (req.headers.cookie || "")
            .split(";")
            .map((x) => x.trim())
            .find((x) => x.startsWith("club_session="))
            ?.slice(13);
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
        if (path === "/api/snapshot" && req.method === "GET")
          return send(res, 200, snapshot(db, u, { mode, policyReference }));
        if (path === "/api/admin/operations" && req.method === "GET") {
          if (u.role !== "admin") fail(403, "Нет доступа");
          return send(res, 200, {
            audit: db
              .prepare("SELECT * FROM audit ORDER BY rowid DESC LIMIT 100")
              .all(),
            anomalies: db
              .prepare("SELECT * FROM anomalies ORDER BY rowid DESC")
              .all(),
            outbox: db
              .prepare(
                "SELECT id,type,entity,status,attempts,created FROM outbox ORDER BY rowid DESC LIMIT 100",
              )
              .all(),
            queueCounts: Object.fromEntries(
              db
                .prepare("SELECT status,COUNT(*) n FROM outbox GROUP BY status")
                .all()
                .map((row) => [row.status, row.n]),
            ),
            integrations: {
              bitrix: !!(
                process.env.BITRIX_WEBHOOK_URL &&
                process.env.BITRIX_MAPPING_FILE
              ),
              sso: mode === "production",
              database: "SQLite (пилот)",
            },
          });
        }
        if (path === "/api/admin/report" && req.method === "GET") {
          if (u.role !== "admin") fail(403, "Нет права на выгрузку");
          const format = url.searchParams.get("format") || "csv";
          if (!["csv", "xlsx"].includes(format))
            fail(400, "Выберите CSV или XLSX");
          const from = url.searchParams.get("from") || "",
            to = url.searchParams.get("to") || "",
            category = url.searchParams.get("category") || "",
            faculty = url.searchParams.get("faculty") || "";
          for (const value of [from, to])
            if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value))
              fail(400, "Некорректный период");
          if (from && to && from > to)
            fail(400, "Начало периода позже окончания");
          const rows = db
            .prepare(
              "SELECT l.*,SUM(l.available) OVER(PARTITION BY l.person,l.category ORDER BY l.rowid) availableAfter,SUM(l.reserved) OVER(PARTITION BY l.person,l.category ORDER BY l.rowid) reservedAfter,SUM(l.spent) OVER(PARTITION BY l.person,l.category ORDER BY l.rowid) spentAfter,p.name,p.faculty,p.grp,a.title,a.version,a.owner,a.status applicationStatus FROM ledger l JOIN people p ON p.id=l.person LEFT JOIN applications a ON a.id=l.application ORDER BY l.rowid",
            )
            .all()
            .filter(
              (l) =>
                (!from || l.created.slice(0, 10) >= from) &&
                (!to || l.created.slice(0, 10) <= to) &&
                (!category || l.category === category) &&
                (!faculty || l.faculty === faculty),
            );
          const headers = [
            "Дата UTC",
            "ID операции",
            "personId",
            "ФИО",
            "Факультет",
            "Группа",
            "Направление",
            "Операция",
            "Доступно (изменение)",
            "Резерв (изменение)",
            "Использовано (изменение)",
            "Доступно после",
            "Резерв после",
            "Использовано после",
            "Заявка",
            "Возможность",
            "Версия",
            "Подразделение",
            "Статус заявки",
            "Основание",
            "Исполнитель",
          ];
          const data = rows.map((l) => [
            l.created,
            l.id,
            l.person,
            l.name,
            l.faculty,
            l.grp,
            l.category,
            l.type,
            l.available,
            l.reserved,
            l.spent,
            l.availableAfter,
            l.reservedAfter,
            l.spentAfter,
            l.application,
            l.title,
            l.version,
            l.owner,
            l.applicationStatus,
            l.reason,
            l.actor,
          ]);
          audit(db, u, "report.export", "ledger", {
            format,
            from,
            to,
            category,
            faculty,
            rows: rows.length,
          });
          res.setHeader("Cache-Control", "no-store");
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="club-report.${format}"`,
          );
          if (format === "csv") {
            res.setHeader("Content-Type", "text/csv; charset=utf-8");
            return res.end(
              "\ufeff" +
                [headers, ...data]
                  .map((row) =>
                    row
                      .map((v) => '"' + safeCell(v).replaceAll('"', '""') + '"')
                      .join(";"),
                  )
                  .join("\r\n"),
            );
          }
          const sheet = [
            headers.map((value) => ({
              value,
              type: String,
              fontWeight: "bold",
            })),
            ...data.map((row) =>
              row.map((v) => (typeof v === "number" ? v : safeCell(v))),
            ),
          ];
          const lastColumn = String.fromCharCode(64 + headers.length);
          const filter = {
            files: {
              transform: {
                "xl/worksheets/sheet{id}.xml": {
                  transform: (xml) =>
                    xml.replace(
                      "</sheetData>",
                      '</sheetData><autoFilter ref="A1:' +
                        lastColumn +
                        sheet.length +
                        '"/>',
                    ),
                },
              },
            },
          };
          const workbook = writeXlsxFile(
            sheet,
            {
              sheet: "Операции",
              stickyRowsCount: 1,
              columns: headers.map(() => ({ width: 22 })),
            },
            { features: [filter] },
          );
          res.setHeader(
            "Content-Type",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          );
          return res.end(await workbook.toBuffer());
        }
        if (path.startsWith("/api/commands/") && req.method === "POST") {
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
