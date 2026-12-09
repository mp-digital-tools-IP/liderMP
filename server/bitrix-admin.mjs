import { readFileSync } from "node:fs";
import {
  bitrixTransport,
  inspectBitrixFields,
  validateMapping,
} from "./bitrix.mjs";
import { inspectMemberSchema } from "./check-integrations.mjs";
import { inspectInboxFields, validateInbox } from "./bitrix-inbox.mjs";

const readConfig = (file) => JSON.parse(readFileSync(file, "utf8"));

// Client input cannot change the URL, the mapping location or the REST methods.
// Return only schema metadata. Never pass upstream error messages or URLs to the UI.
export async function checkPortalConnection(
  env,
  transport = bitrixTransport,
  load = readConfig,
) {
  const result = { status: "NOT_CONFIGURED", mutations: 0 };
  if (!env.BITRIX_WEBHOOK_URL) return result;
  let call;
  try {
    const rest = transport(env.BITRIX_WEBHOOK_URL);
    call = (method, params) => {
      if (
        !["crm.type.list", "crm.item.fields", "crm.category.list"].includes(
          method,
        )
      )
        throw Error("Schema reads only");
      return rest(method, params);
    };
    const schema = await inspectMemberSchema(call);
    result.member = {
      entityTypeId: schema.entityTypeId,
      categories: schema.categories,
      keyReady: schema.keyReady,
      found: schema.foundFields.length,
      expected: schema.expectedFields.length,
      missing: schema.missingFields,
      studentKey: schema.expectedFields.find((s) => s.endsWith("_STUDENT_ID")),
      groupField: schema.foundFields.find((s) => s.endsWith("_STUDY_GROUP")),
    };
  } catch {
    return { ...result, status: "SCHEMA_UNAVAILABLE" };
  }
  if (!result.member.keyReady) return { ...result, status: "KEY_MISMATCH" };
  if (!env.BITRIX_MAPPING_FILE) return { ...result, status: "MEMBER_ONLY" };
  try {
    const mapping = validateMapping(load(env.BITRIX_MAPPING_FILE));
    const { member } = result;
    if (
      member.entityTypeId !== mapping.member.entityTypeId ||
      mapping.member.externalKeyMode !== "personId" ||
      mapping.member.externalKeyField !== member.studentKey ||
      !member.categories.some((item) => item.id === mapping.member.categoryId)
    )
      return { ...result, status: "CARD_MISMATCH" };
    result.categoryId = mapping.member.categoryId;
    result.checks = await inspectBitrixFields(mapping, call);
    if (env.BITRIX_INBOX_MAPPING_FILE) {
      const inbox = validateInbox(load(env.BITRIX_INBOX_MAPPING_FILE));
      if (
        result.checks.some((item) => item.entityTypeId === inbox.entityTypeId)
      )
        return { ...result, status: "MAPPING_ERROR" };
      result.checks.push(await inspectInboxFields(inbox, call));
    }
    return { ...result, status: "SCHEMA_VERIFIED" };
  } catch {
    return { ...result, status: "MAPPING_ERROR" };
  }
}
