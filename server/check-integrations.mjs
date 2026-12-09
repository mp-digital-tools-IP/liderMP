import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bitrixTransport,
  inspectBitrixFields,
  listBitrixCategories,
  validateMapping,
} from "./bitrix.mjs";
import { createApp } from "./app.mjs";
import { openStore } from "./store.mjs";
import { validateInbox, inspectInboxFields } from "./bitrix-inbox.mjs";

export { inspectBitrixFields };

// Field suffixes from the saved club setup. The SPA's internal ID and
// entityTypeId are two different Bitrix identifiers.
const memberFieldSuffixes = [
  "STUDENT_ID",
  "EMAIL",
  "EUS_LOGIN",
  "PHONE",
  "FACULTY",
  "EDU_PROGRAM",
  "STUDY_GROUP",
  "COURSE",
  "ADMISSION_YEAR",
  "EDU_BASIS",
  "EDU_FORM",
  "MATH_SCORE",
  "IT_SCORE",
  "PHYSICS_SCORE",
  "OLYMPIAD",
  "OLYMPIAD_NAME",
  "MEMBERSHIP_BASIS",
  "VIP_CARD",
  "VIP_CARD_NUMBER",
  "DORM_DISCOUNT",
  "MEMBERSHIP_DATE",
  "DATA_SOURCE",
  "SYNC_DATE",
  "ADMIN_COMMENT",
];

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
  if (
    !response?.fields ||
    typeof response.fields !== "object" ||
    Array.isArray(response.fields)
  )
    throw Error("Invalid member schema");
  const internalId = Number(candidates[0].id);
  const knownKey = Object.keys(response.fields).find((key) =>
    /^UF_CRM_\d+_STUDENT_ID$/.test(key),
  );
  const prefix =
    Number.isSafeInteger(internalId) && internalId > 0
      ? "UF_CRM_" + internalId + "_"
      : knownKey?.slice(0, -"STUDENT_ID".length) || "UF_CRM_12_";
  const expectedFields = memberFieldSuffixes.map((suffix) => prefix + suffix);
  const fields = Object.entries(response.fields)
    .filter(([name]) => name.startsWith(prefix))
    .map(([name, meta]) => ({
      name,
      type: meta.type,
      multiple: meta.isMultiple,
      readOnly: meta.isReadOnly,
    }));
  const key = fields.find((field) => field.name === prefix + "STUDENT_ID");
  const keyReady =
    key?.type === "string" &&
    ![true, "Y"].includes(key.multiple) &&
    ![true, "Y"].includes(key.readOnly);
  const foundFields = expectedFields.filter((name) =>
    Object.hasOwn(response.fields, name),
  );
  const missingFields = expectedFields.filter(
    (name) => !Object.hasOwn(response.fields, name),
  );
  const categories = await listBitrixCategories(entityTypeId, call);
  return {
    status: "MEMBER_SCHEMA_READ",
    entityTypeId,
    categories,
    fields,
    expectedFields,
    foundFields,
    missingFields,
    keyReady,
    mutations: 0,
  };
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
      const report = await inspectMemberSchema(
        bitrixTransport(env.BITRIX_WEBHOOK_URL),
      );
      console.log(JSON.stringify(report, null, 2));
      if (!report.keyReady) process.exitCode = 2;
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
