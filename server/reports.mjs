import { audit, fail } from "./store.mjs";
function safeCell(v) {
  const s = String(v ?? "");
  if (typeof v === "number") return Number.isFinite(v) ? s : "";
  return /^[\s]*[=+\-@]|^[\t\r\n]/.test(s) ? "'" + s : s;
}

export function operations(db, integrations) {
  return {
    audit: db
      .prepare("SELECT * FROM audit ORDER BY rowid DESC LIMIT 100")
      .all(),
    anomalies: db.prepare("SELECT * FROM anomalies ORDER BY rowid DESC").all(),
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
    integrations,
  };
}
export function makeReport(db, u, url, writeXlsxFile) {
  const format = url.searchParams.get("format") || "csv";
  if (!["csv", "xlsx"].includes(format)) fail(400, "Выберите CSV или XLSX");
  const from = url.searchParams.get("from") || "",
    to = url.searchParams.get("to") || "",
    category = url.searchParams.get("category") || "",
    faculty = url.searchParams.get("faculty") || "";
  for (const value of [from, to])
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value))
      fail(400, "Некорректный период");
  if (from && to && from > to) fail(400, "Начало периода позже окончания");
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

  if (format === "csv") {
    const csv =
      "\ufeff" +
      [headers, ...data]
        .map((row) =>
          row
            .map((v) => '"' + safeCell(v).replaceAll('"', '""') + '"')
            .join(";"),
        )
        .join("\r\n");
    return { format, contentType: "text/csv; charset=utf-8", csv };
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

  return {
    format,
    contentType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    workbook,
  };
}
