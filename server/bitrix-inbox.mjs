import { command, mutate } from "./store.mjs";

// CRM staff create a separate instruction. Editing a replicated card never moves points.
const allowed = [
  "ACCEPTED",
  "SCHEDULED",
  "CANCELLED",
  "REJECTED",
  "COMPLETED",
  "NO_SHOW",
];
const keys = [
  "state",
  "applicationId",
  "action",
  "slot",
  "reason",
  "outcome",
  "nextStep",
  "receipt",
];
const names = { useOriginalUfNames: "Y" };

export function validateInbox(config) {
  if (
    !Number.isSafeInteger(config?.entityTypeId) ||
    config.entityTypeId <= 0 ||
    !/^[a-z0-9-]{1,36}$/.test(config.sourceId || "")
  )
    throw Error("Set inbox entityTypeId and stable sourceId");
  const fieldNames = keys.map((k) => config.fields?.[k]);
  if (
    fieldNames.some(
      (k) => typeof k !== "string" || !/^UF_CRM_[A-Z0-9_]+$/.test(k),
    ) ||
    new Set(fieldNames).size !== keys.length
  )
    throw Error("Set distinct original CRM field names for inbox");
  return config;
}

export async function inspectInboxFields(config, call) {
  const { fields, entityTypeId } = validateInbox(config);
  const result = await call("crm.item.fields", { entityTypeId, ...names });
  for (const [source, field] of Object.entries(fields)) {
    const meta = result?.fields?.[field];
    const types =
      source === "slot"
        ? ["datetime", "string"]
        : source === "applicationId"
          ? ["integer", "string"]
          : ["string"];
    if (
      !meta ||
      !types.includes(meta.type) ||
      [true, "Y"].includes(meta.isMultiple) ||
      [true, "Y"].includes(meta.isReadOnly)
    )
      throw Error("Invalid inbox field " + field);
  }
  return {
    type: "operator-instructions",
    entityTypeId,
    status: "FIELDS_FOUND",
  };
}

function actorFor(row, bindings) {
  const id = Number(row.createdBy);
  if (
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    (row.updatedBy && Number(row.updatedBy) !== id)
  )
    throw Error("AUTHOR_UNVERIFIED");
  const matched = Object.values(bindings).filter(
    (b) => Number(b.bitrixUserId) === id && b.role === "operator",
  );
  if (
    matched.length !== 1 ||
    typeof matched[0].personId !== "string" ||
    !Array.isArray(matched[0].scope)
  )
    throw Error("OPERATOR_NOT_BOUND");
  return { id: matched[0].personId, role: "operator", scope: matched[0].scope };
}

function applyInstruction(db, row, config, bindings) {
  const { fields } = config;
  const actor = actorFor(row, bindings);
  const applicationId = String(row[fields.applicationId] ?? "");
  const links = db
    .prepare(
      "SELECT entity FROM crm_links WHERE remoteId=? AND entity LIKE 'application:%'",
    )
    .all(applicationId);
  if (links.length !== 1) throw Error("APPLICATION_NOT_LINKED");
  const action = row[fields.action];
  if (!allowed.includes(action)) throw Error("ACTION_NOT_SUPPORTED");
  const body = {
    id: links[0].entity.slice("application:".length),
    status: action,
  };
  for (const key of ["slot", "reason", "outcome", "nextStep"]) {
    if (
      row[fields[key]] !== undefined &&
      row[fields[key]] !== null &&
      row[fields[key]] !== ""
    )
      body[key] = row[fields[key]];
  }
  const token = ["crm", config.sourceId, config.entityTypeId, row.id].join(":");
  // The key belongs to the CRM item, even if a different staff member later edits it.
  command(db, { id: "bitrix-inbox" }, token, { actor: actor.id, body }, () =>
    mutate(db, actor, "transition", body),
  );
}

export async function pullInstructions(db, config, bindings, call, limit = 20) {
  const { entityTypeId, fields } = validateInbox(config);
  const result = await call("crm.item.list", {
    entityTypeId,
    ...names,
    filter: { ["=" + fields.state]: "WAITING" },
    order: { id: "ASC" },
    select: ["id", "createdBy", "updatedBy", ...Object.values(fields)],
  });
  if (!Array.isArray(result?.items)) throw Error("Invalid inbox response");
  const summary = { applied: 0, rejected: 0, awaitingReceipt: 0 };
  for (const row of result.items.slice(0, limit)) {
    if (!Number.isSafeInteger(Number(row.id)) || Number(row.id) <= 0)
      throw Error("Invalid instruction identifier");
    let decision = "APPLIED",
      receipt = "Операция учтена в портале";
    try {
      applyInstruction(db, row, config, bindings);
    } catch (e) {
      // Operational storage failures should be retried, never acknowledged as a user rejection.
      if (
        !e.status &&
        ![
          "AUTHOR_UNVERIFIED",
          "OPERATOR_NOT_BOUND",
          "APPLICATION_NOT_LINKED",
          "ACTION_NOT_SUPPORTED",
        ].includes(e.message)
      )
        throw e;
      decision = "REJECTED";
      receipt = e.message;
    }
    try {
      await call("crm.item.update", {
        entityTypeId,
        id: row.id,
        ...names,
        fields: { [fields.state]: decision, [fields.receipt]: receipt },
      });
      summary[decision === "APPLIED" ? "applied" : "rejected"]++;
    } catch {
      // A repeated delivery reuses the same command key before attempting to acknowledge again.
      summary.awaitingReceipt++;
    }
  }
  return summary;
}
