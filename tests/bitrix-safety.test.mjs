import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  assertLiveDatabase,
  bitrixTransport,
  syncOne,
  validateMapping,
} from "../server/bitrix.mjs";
import {
  inspectBitrixFields,
  inspectMemberSchema,
} from "../server/check-integrations.mjs";
import { openStore, seed } from "../server/store.mjs";

const key = "UF_CRM_8_STUDENT_ID";
const mapping = {
  member: {
    entityTypeId: 201,
    categoryId: 9,
    externalKeyField: key,
    externalKeyMode: "personId",
    useOriginalUfNames: true,
    fields: { title: "title", group: "UF_CRM_8_STUDY_GROUP" },
  },
  application: { entityTypeId: 202, externalKeyField: "ufCrmKey", fields: {} },
  opportunity: { entityTypeId: 203, externalKeyField: "ufCrmKey", fields: {} },
};
const event = {
  type: "member",
  id: "synthetic",
  entity: "student-1",
  status: "PENDING",
};
const match = { id: 501, [key]: event.entity, categoryId: 9 };

function demo(t) {
  const db = openStore();
  t.after(() => db.close());
  seed(db);
  return db;
}

test("the read-only discovery reports the 24 expected UF fields and only available funnel metadata", async () => {
  const calls = [];
  const result = await inspectMemberSchema(async (method, params) => {
    calls.push(method);
    if (method === "crm.type.list")
      return {
        types: [{ title: "Участники клуба", id: 8, entityTypeId: 201 }],
      };
    assert.equal(params.entityTypeId, 201);
    if (method === "crm.category.list")
      return {
        categories: [
          {
            id: "9",
            entityTypeId: "201",
            name: "Учебная воронка",
            isDefault: "Y",
          },
        ],
      };
    assert.equal(method, "crm.item.fields");
    assert.equal(params.useOriginalUfNames, "Y");
    return {
      fields: {
        [key]: { type: "string", isReadOnly: true },
        UF_CRM_8_EMAIL: { type: "string", defaultValue: "ignored metadata" },
        UF_CRM_8_FACULTY: {
          type: "enumeration",
          items: [{ ID: 37, VALUE: "ignored option" }],
        },
        UF_CRM_99_OTHER: { type: "string" },
      },
    };
  });
  assert.deepEqual(calls, [
    "crm.type.list",
    "crm.item.fields",
    "crm.category.list",
  ]);
  assert.equal(result.keyReady, false);
  assert.equal(new Set(result.expectedFields).size, 24);
  assert.deepEqual(result.foundFields, [
    key,
    "UF_CRM_8_EMAIL",
    "UF_CRM_8_FACULTY",
  ]);
  assert.equal(result.missingFields.length, 21);
  assert.ok(result.missingFields.includes("UF_CRM_8_ADMIN_COMMENT"));
  assert.deepEqual(result.categories, [
    { id: 9, name: "Учебная воронка", isDefault: true },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /ignored|UF_CRM_99_OTHER/);
  assert.equal(result.mutations, 0);
});

test("mapping and schema checks reject wrong or unverified CRM funnels without reading cards", async () => {
  for (const id of [-1, 0, "9", 1.5, null]) {
    assert.throws(
      () =>
        validateMapping({
          ...mapping,
          member: { ...mapping.member, categoryId: id },
        }),
      /categoryId/,
    );
  }
  assert.throws(
    () =>
      validateMapping({
        ...mapping,
        member: { ...mapping.member, externalKeyMode: undefined },
      }),
    /personId/,
  );
  const check = (categories) =>
    inspectBitrixFields(mapping, async (method, params) => {
      if (method === "crm.category.list") {
        assert.deepEqual(params, { entityTypeId: mapping.member.entityTypeId });
        return { categories };
      }
      assert.equal(method, "crm.item.fields");
      return {
        fields: {
          title: { type: "string" },
          categoryId: { type: "crm_category" },
          [key]: { type: "string" },
          UF_CRM_8_STUDY_GROUP: { type: "string" },
          ufCrmKey: { type: "string" },
        },
      };
    });
  await assert.rejects(check([{ id: 8 }]), /categoryId/);
  await assert.rejects(
    check([{ id: 9, entityTypeId: 202 }]),
    /another CRM type/,
  );
  const result = await check([{ id: 9, entityTypeId: 201 }]);
  assert.equal(result[0].categoryId, 9);
  assert.equal(result.length, 3);
});

test("the transport admits the documented category lookup with no live credentials", async () => {
  const call = bitrixTransport(
    "https://synthetic.invalid/rest/1/stub/",
    async (url, init) => {
      assert.equal(url.pathname, "/rest/1/stub/crm.category.list.json");
      assert.deepEqual(JSON.parse(init.body), { entityTypeId: 201 });
      return Response.json({ result: { categories: [] } });
    },
  );
  assert.deepEqual(await call("crm.category.list", { entityTypeId: 201 }), {
    categories: [],
  });
  await assert.rejects(call("crm.category.update", {}), /not allowed/);
});

test("category-specific create and subsequent update retain a single CRM association", async (t) => {
  const db = demo(t);
  const methods = [];
  let saved;
  const call = async (method, params) => {
    methods.push(method);
    assert.equal(params.entityTypeId, 201);
    assert.equal(params.useOriginalUfNames, "Y");
    if (method === "crm.item.list") {
      assert.deepEqual(params.select, ["id", key, "categoryId"]);
      assert.equal(params.filter["=" + key], event.entity);
      if (methods.length === 1 || methods.length === 4)
        assert.equal(params.filter["=categoryId"], 9);
      else assert.ok(!Object.hasOwn(params.filter, "=categoryId"));
      return { items: saved ? [saved] : [] };
    }
    if (method === "crm.item.add") {
      assert.equal(params.fields.categoryId, 9);
      saved = { id: 501, ...params.fields };
    } else {
      assert.equal(method, "crm.item.update");
      assert.equal(params.id, 501);
      assert.equal(Object.hasOwn(params.fields, "categoryId"), false);
    }
    return { item: saved };
  };
  assert.equal(await syncOne(db, event, mapping, call), 501);
  assert.equal(await syncOne(db, event, mapping, call), 501);
  assert.deepEqual(methods, [
    "crm.item.list",
    "crm.item.list",
    "crm.item.add",
    "crm.item.list",
    "crm.item.list",
    "crm.item.update",
  ]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM crm_links").get().n, 1);
});

test("wrong keys, duplicate matches, crossed funnels and malformed IDs stop before any CRM write", async (t) => {
  const db = demo(t);
  const wrongCategory = { ...match, categoryId: 5 };
  const cases = [
    [[{ ...match, [key]: "different" }], []],
    [[{ id: 501, categoryId: 9 }], []],
    [[{ ...match, id: "invalid" }], []],
    [[{ ...match, categoryId: undefined }], []],
    [[wrongCategory], []],
    [[], [wrongCategory]],
    [[match, { ...match, id: 503 }], []],
    [[match], [match, wrongCategory]],
    [[match], []],
  ];
  for (const [scoped, all] of cases) {
    const calls = [];
    const call = async (method, params) => {
      calls.push(method);
      return { items: params.filter["=categoryId"] ? scoped : all };
    };
    await assert.rejects(syncOne(db, event, mapping, call), /CRM|external key/);
    assert.ok(calls.every((method) => method === "crm.item.list"));
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM crm_links").get().n, 0);
});

test("a vanished or already-owned CRM link cannot be replaced by an add or rebound to somebody else", async (t) => {
  const db = demo(t);
  const calls = [];
  let rows = [];
  const call = async (method) => {
    calls.push(method);
    return { items: rows };
  };
  db.prepare("INSERT INTO crm_links VALUES(?,?)").run(
    "member:" + event.entity,
    "500",
  );
  await assert.rejects(syncOne(db, event, mapping, call), /existing link/);
  rows = [match];
  await assert.rejects(syncOne(db, event, mapping, call), /existing link/);
  db.prepare("UPDATE crm_links SET entity=?,remoteId=?").run(
    "member:other",
    "501",
  );
  await assert.rejects(syncOne(db, event, mapping, call), /already bound/);
  assert.ok(calls.every((method) => method === "crm.item.list"));
});

test("the CLI database guard rejects marker-only and legacy demo databases before any writes", (t) => {
  const db = openStore();
  t.after(() => db.close());
  assert.doesNotThrow(() => assertLiveDatabase(db));
  seed(db);
  assert.throws(() => assertLiveDatabase(db), /demo database/);
  db.prepare("UPDATE people SET name=? WHERE id=?").run(
    "Учебный пример",
    "student-1",
  );
  assert.doesNotThrow(() => assertLiveDatabase(db));
  db.exec("CREATE TABLE club_demo_state (id INTEGER PRIMARY KEY)");
  assert.throws(() => assertLiveDatabase(db), /demo database/);
});

test("the live CLI detects a demo file before opening a writable store or creating the REST transport", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "club-crm-guard-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const path = join(temp, "synthetic.sqlite");
  const config = join(temp, "fixture.json");
  writeFileSync(config, JSON.stringify(mapping));
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE club_demo_state (id INTEGER PRIMARY KEY)");
  db.close();
  const run = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("../server/bitrix.mjs", import.meta.url))],
    {
      env: {
        DATABASE_PATH: path,
        BITRIX_MAPPING_FILE: config,
        BITRIX_WEBHOOK_URL: "invalid:disabled",
      },
      encoding: "utf8",
      windowsHide: true,
      timeout: 10000,
    },
  );
  assert.equal(run.status, 1, run.error?.message);
  assert.match(run.stderr, /demo database/);
  const read = new DatabaseSync(path, { readOnly: true });
  try {
    assert.equal(
      read
        .prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'")
        .get().n,
      1,
    );
  } finally {
    read.close();
  }
});
