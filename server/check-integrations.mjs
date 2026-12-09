import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bitrixTransport, validateMapping, nameMode } from "./bitrix.mjs";
import { createApp } from "./index.mjs";
import { openStore } from "./store.mjs";
import { validateInbox, inspectInboxFields } from "./bitrix-inbox.mjs";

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
    checks.push({
      type,
      entityTypeId: config.entityTypeId,
      mappedFields: required.size,
      status: "FIELDS_FOUND",
    });
  }
  return checks;
}

export async function inspectMemberSchema(call) {
  const title = "Участники клуба";
  const result = await call("crm.type.list", { filter: { "=title": title } });
  const candidates =
    result?.types?.filter((item) => item.title === title) || [];
  if (candidates.length !== 1)
    throw Error("Expected one available smart process named «Участники клуба»");
  const entityTypeId = Number(candidates[0].entityTypeId);
  if (!Number.isSafeInteger(entityTypeId) || entityTypeId <= 0)
    throw Error("Invalid entityTypeId");
  const response = await call("crm.item.fields", {
    entityTypeId,
    useOriginalUfNames: "Y",
  });
  if (!response?.fields || typeof response.fields !== "object")
    throw Error("Invalid member schema");
  const fields = Object.entries(response.fields)
    .filter(([name]) => name.startsWith("UF_CRM_12_"))
    .map(([name, meta]) => ({
      name,
      type: meta.type,
      multiple: meta.isMultiple,
      readOnly: meta.isReadOnly,
    }));
  const key = fields.find((f) => f.name === "UF_CRM_12_STUDENT_ID");
  if (
    !key ||
    key.type !== "string" ||
    [true, "Y"].includes(key.multiple) ||
    [true, "Y"].includes(key.readOnly)
  )
    throw Error("Expected writable single string UF_CRM_12_STUDENT_ID");
  return { status: "MEMBER_SCHEMA_READ", entityTypeId, fields, mutations: 0 };
}

export function inspectIdentityConfig(env, bindings) {
  const db = openStore();
  try {
    createApp({
      db,
      mode: "production",
      host: "127.0.0.1",
      origin: env.APP_ORIGIN,
      issuer: env.SSO_ISSUER,
      audience: env.SSO_AUDIENCE,
      jwks: env.SSO_JWKS_URL,
      roleBindings: bindings,
    });
    return {
      status: "CONFIGURED_NOT_CONNECTED",
      bindings: Object.keys(bindings).length,
    };
  } finally {
    db.close();
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const env = process.env;
    if (process.argv.includes("--member-schema")) {
      if (!env.BITRIX_WEBHOOK_URL)
        throw Error("Set BITRIX_WEBHOOK_URL for read-only schema inspection");
      console.log(
        JSON.stringify(
          await inspectMemberSchema(bitrixTransport(env.BITRIX_WEBHOOK_URL)),
          null,
          2,
        ),
      );
    } else {
      if (
        !env.ROLE_BINDINGS_FILE ||
        !env.BITRIX_MAPPING_FILE ||
        !env.BITRIX_WEBHOOK_URL
      )
        throw Error(
          "Set ROLE_BINDINGS_FILE, BITRIX_MAPPING_FILE and BITRIX_WEBHOOK_URL",
        );
      const bindings = JSON.parse(readFileSync(env.ROLE_BINDINGS_FILE, "utf8"));
      const mapping = validateMapping(
        JSON.parse(readFileSync(env.BITRIX_MAPPING_FILE, "utf8")),
      );
      const call = bitrixTransport(env.BITRIX_WEBHOOK_URL);
      const inbox = env.BITRIX_INBOX_MAPPING_FILE
        ? validateInbox(
            JSON.parse(readFileSync(env.BITRIX_INBOX_MAPPING_FILE, "utf8")),
          )
        : null;
      if (
        inbox &&
        ["member", "application", "opportunity"].some(
          (type) => mapping[type].entityTypeId === inbox.entityTypeId,
        )
      )
        throw Error("Use a separate instruction smart process");
      const result = {
        identity: inspectIdentityConfig(env, bindings),
        bitrix: { status: "CONFIGURED_NOT_CONNECTED" },
        mutations: 0,
      };
      if (process.argv.includes("--online")) {
        result.bitrix = {
          status: "SCHEMA_READ",
          checks: await inspectBitrixFields(mapping, call),
        };
        if (inbox)
          result.bitrix.checks.push(await inspectInboxFields(inbox, call));
      }
      console.log(JSON.stringify(result, null, 2));
    }
  } catch (e) {
    console.error("Configuration check failed:", e.message);
    process.exitCode = 2;
  }
}
