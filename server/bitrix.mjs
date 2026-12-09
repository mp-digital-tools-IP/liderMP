import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { openStore, balances } from "./store.mjs";
import {
  inspectInboxFields,
  pullInstructions,
  validateInbox,
} from "./bitrix-inbox.mjs";
const error = (message, uncertain = false) =>
  Object.assign(new Error(message), { uncertain });
export function bitrixTransport(webhook, fetcher = fetch) {
  const base = new URL(webhook);
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    !/^\/rest\/\d+\/[^/]+\/$/.test(base.pathname)
  )
    throw Error("Use an HTTPS incoming webhook URL ending /rest/user/secret/");
  return async (method, params) => {
    if (
      ![
        "crm.type.list",
        "crm.category.list",
        "crm.item.list",
        "crm.item.add",
        "crm.item.update",
        "crm.item.fields",
      ].includes(method)
    )
      throw Error("REST method not allowed");
    let res;
    try {
      res = await fetcher(new URL(method + ".json", base), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      });
    } catch {
      throw error("REST transport failed", method === "crm.item.add");
    }
    if (!res.ok)
      throw error("REST HTTP " + res.status, method === "crm.item.add");
    let body;
    try {
      body = await res.json();
    } catch {
      throw error("REST response invalid", method === "crm.item.add");
    }
    if (body.error)
      throw error(
        "REST error: " +
          String(body.error)
            .replace(/[^A-Z0-9_]/gi, "")
            .slice(0, 80),
        method === "crm.item.add" && body.error === "INTERNAL_SERVER_ERROR",
      );
    return body.result;
  };
}
const sources = {
  member: [
    "id",
    "title",
    "status",
    "faculty",
    "group",
    "mentor",
    "policy",
    "balances",
  ],
  application: [
    "id",
    "title",
    "personId",
    "opportunityId",
    "version",
    "category",
    "cost",
    "status",
    "slot",
    "requested",
    "changeKind",
    "changeStatus",
  ],
  opportunity: [
    "id",
    "title",
    "category",
    "cost",
    "status",
    "quota",
    "version",
    "owner",
    "description",
  ],
};

// Keep the default camelCase contract for existing installations.
export const nameMode = (config) =>
  config.useOriginalUfNames ? { useOriginalUfNames: "Y" } : {};
const userField = (field, original) =>
  typeof field === "string" &&
  (original ? /^UF_CRM_[A-Z0-9_]+$/ : /^ufCrm[A-Za-z0-9_]+$/).test(field);

export function validateMapping(mapping) {
  const ids = new Set();
  for (const type of ["member", "application", "opportunity"]) {
    const c = mapping[type];
    if (!c || !Number.isSafeInteger(c.entityTypeId) || c.entityTypeId <= 0)
      throw Error("Configure entityTypeId for " + type);
    if (ids.has(c.entityTypeId))
      throw Error("Use distinct entityTypeId values");
    ids.add(c.entityTypeId);
    if (
      c.categoryId !== undefined &&
      (!Number.isSafeInteger(c.categoryId) || c.categoryId < 1)
    )
      throw Error("Configure a positive categoryId for " + type);
    if (
      c.useOriginalUfNames !== undefined &&
      typeof c.useOriginalUfNames !== "boolean"
    )
      throw Error("useOriginalUfNames must be boolean");
    if (!userField(c.externalKeyField, c.useOriginalUfNames))
      throw Error("Configure REST externalKeyField for " + type);
    if (
      c.externalKeyMode &&
      !(type === "member" && c.externalKeyMode === "personId")
    )
      throw Error("Invalid external key mode");
    if (
      type === "member" &&
      /^UF_CRM_\d+_STUDENT_ID$/.test(c.externalKeyField) &&
      c.externalKeyMode !== "personId"
    )
      throw Error("Use personId for the existing CRM student identifier");
    if (!c.fields || typeof c.fields !== "object" || Array.isArray(c.fields))
      throw Error("Configure fields for " + type);
    const targets = new Set([c.externalKeyField]);
    for (const [source, field] of Object.entries(c.fields)) {
      if (!sources[type].includes(source))
        throw Error("Unknown source field " + source);
      if (
        !userField(field, c.useOriginalUfNames) &&
        !["title", "stageId", "assignedById"].includes(field)
      )
        throw Error("Invalid REST field");
      if (targets.has(field)) throw Error("Duplicate target field in " + type);
      targets.add(field);
    }
    for (const [source, values] of Object.entries(c.valueMaps || {})) {
      if (
        !Object.hasOwn(c.fields, source) ||
        !values ||
        typeof values !== "object" ||
        Array.isArray(values) ||
        !Object.keys(values).length ||
        Object.values(values).some(
          (value) => !["string", "number"].includes(typeof value),
        )
      )
        throw Error("Invalid value map in " + type);
    }
  }
  return mapping;
}

function crmId(value) {
  if (typeof value === "string" && /^[1-9]\d*$/.test(value))
    value = Number(value);
  if (!Number.isSafeInteger(value) || value <= 0)
    throw Error("Invalid CRM identifier");
  return value;
}

export async function listBitrixCategories(entityTypeId, call) {
  const result = await call("crm.category.list", { entityTypeId });
  if (!Array.isArray(result?.categories))
    throw Error("Invalid CRM category list");
  return result.categories.map((row) => {
    if (
      row.entityTypeId !== undefined &&
      crmId(row.entityTypeId) !== entityTypeId
    )
      throw Error("Category belongs to another CRM type");
    return {
      id: crmId(row.id),
      name: String(row.name ?? ""),
      isDefault: [true, "Y"].includes(row.isDefault),
    };
  });
}

// Read-only schema inspection. Never call item.add or item.update here.
export async function inspectBitrixFields(mapping, call) {
  validateMapping(mapping);
  const checks = [];
  for (const type of ["member", "application", "opportunity"]) {
    const config = mapping[type];
    const result = await call("crm.item.fields", {
      entityTypeId: config.entityTypeId,
      ...nameMode(config),
    });
    const fields = result?.fields;
    if (!fields || typeof fields !== "object" || Array.isArray(fields))
      throw Error("Invalid field schema: " + type);
    const required = new Set([
      "title",
      config.externalKeyField,
      ...(config.categoryId !== undefined ? ["categoryId"] : []),
      ...Object.values(config.fields),
    ]);
    const missing = [...required].filter((k) => !Object.hasOwn(fields, k));
    if (missing.length)
      throw Error("Missing REST fields in " + type + ": " + missing.join(", "));
    for (const name of required) {
      const field = fields[name];
      if (
        field.isReadOnly === true ||
        field.isReadOnly === "Y" ||
        field.isMultiple === true ||
        field.isMultiple === "Y"
      )
        throw Error("Mapped field must be writable and single-valued: " + name);
      if (
        name === config.externalKeyField &&
        field.type &&
        field.type !== "string"
      )
        throw Error("External key must have type string: " + name);
      if (field.type === "enumeration") {
        const source = Object.keys(config.fields).find(
          (k) => config.fields[k] === name,
        );
        const values = config.valueMaps?.[source];
        const ids = new Set(
          (field.items || []).map((item) => String(item.ID ?? item.id)),
        );
        if (!values || Object.values(values).some((v) => !ids.has(String(v))))
          throw Error("Configure published enumeration IDs for " + name);
      }
    }
    if (config.categoryId !== undefined) {
      const categories = await listBitrixCategories(config.entityTypeId, call);
      if (!categories.some((item) => item.id === config.categoryId))
        throw Error("Configured categoryId unavailable for " + type);
    }
    checks.push({
      type,
      entityTypeId: config.entityTypeId,
      ...(config.categoryId !== undefined
        ? { categoryId: config.categoryId }
        : {}),
      mappedFields: required.size,
      status: "FIELDS_FOUND",
    });
  }
  return checks;
}

export function projection(db, event) {
  if (event.type === "member") {
    const p = db.prepare("SELECT * FROM people WHERE id=?").get(event.entity);
    if (!p) throw Error("Member missing");
    return {
      id: p.id,
      title: p.name,
      status: p.status,
      faculty: p.faculty,
      group: p.grp,
      mentor: p.mentor || "",
      policy: p.policy || "",
      balances: JSON.stringify(balances(db, p.id)),
    };
  }
  if (event.type === "application") {
    const a = db
      .prepare(
        "SELECT a.*,q.kind changeKind,q.status changeStatus FROM applications a LEFT JOIN service_requests q ON q.application=a.id WHERE a.id=?",
      )
      .get(event.entity);
    if (!a) throw Error("Application missing");
    return {
      id: a.id,
      title: a.title,
      personId: a.person,
      opportunityId: a.opportunity,
      version: a.version,
      category: a.category,
      cost: a.cost,
      status: a.status,
      slot: a.slot || "",
      requested: a.requested || "",
      changeKind: a.changeKind || "",
      changeStatus: a.changeStatus || "",
    };
  }
  if (event.type === "opportunity") {
    const o = db
      .prepare("SELECT * FROM opportunities WHERE id=?")
      .get(event.entity);
    if (!o) throw Error("Opportunity missing");
    return {
      id: o.id,
      title: o.title,
      category: o.category,
      cost: o.cost,
      status: o.status,
      quota: o.quota,
      version: o.version,
      owner: o.owner,
      description: o.description,
    };
  }
  throw Error("Unsupported event type");
}

async function findCrmItem(config, externalKey, call, scoped) {
  const { entityTypeId, externalKeyField, categoryId } = config;
  const filter = { ["=" + externalKeyField]: externalKey };
  const select = ["id", externalKeyField];
  if (categoryId !== undefined) {
    select.push("categoryId");
    if (scoped) filter["=categoryId"] = categoryId;
  }
  const result = await call("crm.item.list", {
    ...nameMode(config),
    entityTypeId,
    filter,
    select,
  });
  if (!Array.isArray(result?.items)) throw Error("Invalid list response");
  if (result.items.length > 1) throw Error("Duplicate external key in CRM");
  if (result.items.length === 0) return null;
  const row = result.items[0];
  if (row?.[externalKeyField] !== externalKey)
    throw Error("CRM returned a missing or mismatched external key");
  if (categoryId !== undefined && crmId(row.categoryId) !== categoryId)
    throw Error("CRM item belongs to a different category");
  return crmId(row.id);
}

export async function syncOne(db, event, mapping, call) {
  const config = mapping[event.type];
  if (!config) throw Error("Entity mapping missing");
  const externalKey =
    config.externalKeyMode === "personId"
      ? event.entity
      : "club:" + event.type + ":" + event.entity;
  const values = projection(db, event),
    fields = { [config.externalKeyField]: externalKey };
  for (const [source, target] of Object.entries(config.fields)) {
    if (!(source in values)) throw Error("Unknown source field " + source);
    const valueMap = config.valueMaps?.[source];
    if (valueMap && !Object.hasOwn(valueMap, values[source]))
      throw Error("Unmapped CRM value for " + source);
    fields[target] = valueMap ? valueMap[values[source]] : values[source];
  }
  if (!fields.title) fields.title = values.title;
  const localKey = event.type + ":" + event.entity;
  const link = db
    .prepare("SELECT remoteId FROM crm_links WHERE entity=?")
    .get(localKey);
  let remoteId = await findCrmItem(config, externalKey, call, true);
  // The key must also be unique across funnels of the same smart process.
  // A move to another category must never trigger a second add.
  if (
    config.categoryId !== undefined &&
    (await findCrmItem(config, externalKey, call, false)) !== remoteId
  )
    throw Error("Inconsistent external key lookup across CRM categories");
  if (link && crmId(link.remoteId) !== remoteId)
    throw Error("CRM item no longer matches the existing link");
  if (remoteId !== null) {
    const conflict = db
      .prepare(
        "SELECT 1 FROM crm_links WHERE remoteId=? AND entity LIKE ? AND entity<>?",
      )
      .get(String(remoteId), event.type + ":%", localKey);
    if (conflict)
      throw Error("CRM item is already bound to another local record");
    await call("crm.item.update", {
      ...nameMode(config),
      entityTypeId: config.entityTypeId,
      id: remoteId,
      fields,
    });
  } else {
    if (event.status === "UNCERTAIN")
      throw error(
        "No CRM item found after uncertain add; manual review required",
        true,
      );
    if (config.categoryId !== undefined) fields.categoryId = config.categoryId;
    const created = await call("crm.item.add", {
      ...nameMode(config),
      entityTypeId: config.entityTypeId,
      fields,
    });
    try {
      remoteId = crmId(created?.item?.id);
    } catch {
      throw error("Invalid item id after add", true);
    }
  }
  db.prepare(
    "INSERT INTO crm_links VALUES(?,?) ON CONFLICT(entity) DO UPDATE SET remoteId=excluded.remoteId",
  ).run(localKey, String(remoteId));
  db.prepare(
    "UPDATE outbox SET status='SENT',attempts=attempts+1,lastError=NULL,remoteId=? WHERE id=?",
  ).run(String(remoteId), event.id);
  return remoteId;
}
export async function flushOutbox(db, mapping, call, { limit = 20 } = {}) {
  validateMapping(mapping);
  db.exec(
    "CREATE TABLE IF NOT EXISTS worker_lock(name TEXT PRIMARY KEY,owner TEXT NOT NULL,until INTEGER NOT NULL)",
  );
  const owner = randomUUID();
  db.exec("BEGIN IMMEDIATE");
  try {
    const lock = db
      .prepare("SELECT * FROM worker_lock WHERE name='bitrix'")
      .get();
    if (lock && lock.until > Date.now())
      throw Error("Another Bitrix worker is running");
    db.prepare(
      "INSERT INTO worker_lock VALUES('bitrix',?,?) ON CONFLICT(name) DO UPDATE SET owner=excluded.owner,until=excluded.until",
    ).run(owner, Date.now() + 120000);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  db.prepare(
    "UPDATE outbox SET status='UNCERTAIN' WHERE status='SENDING'",
  ).run();
  let sent = 0,
    failed = 0;
  try {
    const events = db
      .prepare(
        `SELECT e.* FROM outbox e
         WHERE e.status IN ('PENDING','UNCERTAIN')
           AND NOT EXISTS (SELECT 1 FROM outbox older WHERE older.type=e.type AND older.entity=e.entity
                           AND older.rowid<e.rowid AND older.status<>'SENT')
         ORDER BY CASE WHEN e.status='PENDING' THEN 0 ELSE 1 END,e.attempts,e.rowid LIMIT ?`,
      )
      .all(limit);
    const blocked = new Set();
    for (const event of events) {
      const entity = event.type + ":" + event.entity;
      if (blocked.has(entity)) continue;
      db.prepare(
        "UPDATE worker_lock SET until=? WHERE name='bitrix' AND owner=?",
      ).run(Date.now() + 120000, owner);
      try {
        db.prepare("UPDATE outbox SET status='SENDING' WHERE id=?").run(
          event.id,
        );
        await syncOne(db, event, mapping, call);
        sent++;
      } catch (e) {
        failed++;
        blocked.add(entity);
        db.prepare(
          "UPDATE outbox SET status=?,attempts=attempts+1,lastError=? WHERE id=?",
        ).run(
          e.uncertain || event.status === "UNCERTAIN" ? "UNCERTAIN" : "ERROR",
          String(e.message).slice(0, 200),
          event.id,
        );
      }
    }
    return { sent, failed };
  } finally {
    db.prepare("DELETE FROM worker_lock WHERE name='bitrix' AND owner=?").run(
      owner,
    );
  }
}

// Local simulations call flushOutbox with a test transport. Only the live
// command may connect its real REST transport to a checked database.
export function assertLiveDatabase(db) {
  const marked = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='club_demo_state' COLLATE NOCASE",
    )
    .get();
  if (
    marked ||
    db
      .prepare("SELECT 1 FROM people WHERE id=? AND name=?")
      .get("student-1", "Александра Демонстрационная")
  )
    throw Error("Refusing to send a demo database to Bitrix24");
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (!process.env.BITRIX_WEBHOOK_URL || !process.env.BITRIX_MAPPING_FILE) {
    console.error("Bitrix is not configured. No network request made.");
    process.exitCode = 2;
  } else {
    try {
      const mapping = validateMapping(
        JSON.parse(readFileSync(process.env.BITRIX_MAPPING_FILE, "utf8")),
      );
      const path = process.env.DATABASE_PATH;
      if (!path || !existsSync(path))
        throw Error("Set an existing DATABASE_PATH");
      const candidate = new DatabaseSync(path, { readOnly: true });
      try {
        assertLiveDatabase(candidate);
      } finally {
        candidate.close();
      }
      const call = bitrixTransport(process.env.BITRIX_WEBHOOK_URL);
      let inbox = null,
        bindings = {};
      if (process.env.BITRIX_INBOX_MAPPING_FILE) {
        inbox = validateInbox(
          JSON.parse(
            readFileSync(process.env.BITRIX_INBOX_MAPPING_FILE, "utf8"),
          ),
        );
        if (
          ["member", "application", "opportunity"].some(
            (type) => mapping[type]?.entityTypeId === inbox.entityTypeId,
          )
        )
          throw Error("Use a separate instruction smart process");
        bindings = JSON.parse(
          readFileSync(process.env.ROLE_BINDINGS_FILE, "utf8"),
        );
      }
      await inspectBitrixFields(mapping, call);
      if (inbox) await inspectInboxFields(inbox, call);
      const db = openStore(path);
      let result;
      try {
        assertLiveDatabase(db);
        result = await flushOutbox(db, mapping, call);
        if (inbox)
          result.inbox = await pullInstructions(db, inbox, bindings, call);
      } finally {
        db.close();
      }
      console.log(JSON.stringify(result));
      if (result.failed || result.inbox?.awaitingReceipt) process.exitCode = 1;
    } catch (e) {
      console.error("Bitrix sync failed:", e.message);
      process.exitCode = 1;
    }
  }
}
