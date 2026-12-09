import { test } from "node:test";
import assert from "node:assert/strict";
import {
  command,
  mutate,
  openStore,
  seed,
  balances,
} from "../server/store.mjs";
import { flushOutbox, validateMapping } from "../server/bitrix.mjs";
import {
  inspectMemberSchema,
  inspectBitrixFields,
} from "../server/check-integrations.mjs";
import {
  pullInstructions,
  inspectInboxFields,
} from "../server/bitrix-inbox.mjs";

const member = {
  entityTypeId: 101,
  useOriginalUfNames: true,
  externalKeyMode: "personId",
  externalKeyField: "UF_CRM_12_STUDENT_ID",
  fields: { title: "title", faculty: "UF_CRM_12_FACULTY" },
  valueMaps: { faculty: { "Информационные технологии": 37 } },
};
const simple = (id) => ({
  entityTypeId: id,
  externalKeyField: "ufCrmExternalKey",
  fields: { title: "title", status: "ufCrmStatus" },
});
const mappings = { member, application: simple(102), opportunity: simple(103) };
const inbox = {
  sourceId: "test",
  entityTypeId: 104,
  fields: {
    state: "UF_CRM_15_STATE",
    applicationId: "UF_CRM_15_APP",
    action: "UF_CRM_15_ACTION",
    slot: "UF_CRM_15_SLOT",
    reason: "UF_CRM_15_REASON",
    outcome: "UF_CRM_15_RESULT",
    nextStep: "UF_CRM_15_NEXT",
    receipt: "UF_CRM_15_RECEIPT",
  },
};
const bindings = {
  sub1: {
    role: "operator",
    personId: "staff-career",
    scope: ["career"],
    bitrixUserId: 15,
  },
};
const student = { id: "student-1", role: "student", scope: [] };

function fixture(t) {
  const db = openStore();
  seed(db);
  t.after(() => db.close());
  command(db, student, "join-test", {}, () =>
    mutate(db, student, "accept", {}),
  );
  const app = command(db, student, "apply-test", {}, () =>
    mutate(db, student, "apply", { opportunity: "career", version: 1 }),
  );
  return { db, app };
}
function instruction(id, action, extras = {}) {
  return {
    id,
    createdBy: 15,
    updatedBy: 15,
    [inbox.fields.state]: "WAITING",
    [inbox.fields.applicationId]: 52,
    [inbox.fields.action]: action,
    ...extras,
  };
}

test("существующая карточка связывается по UF_CRM_12_STUDENT_ID и получает ID факультета", async (t) => {
  const { db } = fixture(t);
  let memberUpdates = 0,
    appAdds = 0;
  const call = async (method, p) => {
    if (p.entityTypeId === 101) {
      assert.equal(p.useOriginalUfNames, "Y");
      if (method === "crm.item.list") {
        assert.deepEqual(p.filter, { "=UF_CRM_12_STUDENT_ID": "student-1" });
        return { items: [{ id: 51, UF_CRM_12_STUDENT_ID: "student-1" }] };
      }
      assert.equal(method, "crm.item.update");
      assert.equal(p.id, 51);
      assert.equal(p.fields.UF_CRM_12_FACULTY, 37);
      memberUpdates++;
      return { item: { id: 51 } };
    }
    if (method === "crm.item.list") return { items: [] };
    assert.equal(method, "crm.item.add");
    appAdds++;
    return { item: { id: 52 } };
  };
  assert.deepEqual(await flushOutbox(db, mappings, call), {
    sent: 2,
    failed: 0,
  });
  assert.equal(memberUpdates, 1);
  assert.equal(appAdds, 1);
});

test("команда сотрудника из CRM проходит доменные проверки; потеря квитанции не списывает дважды", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: new Date("2031-02-01T10:00:00Z"),
  });
  const { db, app } = fixture(t);
  db.prepare("INSERT INTO crm_links VALUES(?,?)").run(
    "application:" + app.id,
    "52",
  );
  let items = [],
    lost = false;
  const call = async (method, p) => {
    assert.equal(p.entityTypeId, 104);
    assert.equal(p.useOriginalUfNames, "Y");
    if (method === "crm.item.list")
      return {
        items: items.filter((i) => i[inbox.fields.state] === "WAITING"),
      };
    assert.equal(method, "crm.item.update");
    if (lost) throw Error("receipt unavailable");
    Object.assign(
      items.find((i) => i.id === p.id),
      p.fields,
    );
    return { item: { id: p.id } };
  };
  items = [
    instruction(100, "ACCEPTED"),
    instruction(101, "SCHEDULED", {
      [inbox.fields.slot]: "2031-02-02T10:00:00Z",
    }),
  ];
  assert.equal((await pullInstructions(db, inbox, bindings, call)).applied, 2);
  items = [
    instruction(102, "COMPLETED", {
      [inbox.fields.outcome]: "Проверили резюме",
    }),
  ];
  assert.equal((await pullInstructions(db, inbox, bindings, call)).rejected, 1);
  t.mock.timers.tick(86400000);
  items = [
    instruction(103, "COMPLETED", {
      [inbox.fields.outcome]: "Проверили резюме",
      [inbox.fields.nextStep]: "Отправить портфолио",
    }),
  ];
  lost = true;
  assert.equal(
    (await pullInstructions(db, inbox, bindings, call)).awaitingReceipt,
    1,
  );
  lost = false;
  assert.equal((await pullInstructions(db, inbox, bindings, call)).applied, 1);
  assert.equal(
    db.prepare("SELECT COUNT(*) n FROM ledger WHERE type='DEBIT'").get().n,
    1,
  );
  assert.equal(
    balances(db, student.id).find((x) => x.category === "career").spent,
    5000,
  );
});

test("входящая команда учитывает автора CRM и назначенное подразделение", async (t) => {
  const { db, app } = fixture(t);
  db.prepare("INSERT INTO crm_links VALUES(?,?)").run(
    "application:" + app.id,
    "52",
  );
  let receipt;
  const unknown = instruction(200, "ACCEPTED", { updatedBy: 88 });
  const call = async (m, p) =>
    m === "crm.item.list" ? { items: [unknown] } : (receipt = p.fields);
  assert.equal((await pullInstructions(db, inbox, bindings, call)).rejected, 1);
  assert.equal(receipt[inbox.fields.receipt], "AUTHOR_UNVERIFIED");
  unknown.updatedBy = 15;
  const wrong = { sub: { ...bindings.sub1, scope: ["dpo"] } };
  assert.equal((await pullInstructions(db, inbox, wrong, call)).rejected, 1);
  assert.equal(
    db.prepare("SELECT status FROM applications WHERE id=?").get(app.id).status,
    "SUBMITTED",
  );
});

test("после неопределённого создания новая версия не обходит заблокированную запись", async (t) => {
  const { db, app } = fixture(t);
  db.prepare(
    "UPDATE outbox SET status='UNCERTAIN' WHERE type='application'",
  ).run();
  db.prepare(
    "INSERT INTO outbox(id,type,entity,payload,created) VALUES('new','application',?,'{}','2026-01-02')",
  ).run(app.id);
  let appAdds = 0;
  const call = async (method, p) => {
    if (p.entityTypeId === 102) {
      if (method === "crm.item.add") appAdds++;
      throw Error("Temporary unavailable");
    }
    return method === "crm.item.list"
      ? { items: [{ id: 51, UF_CRM_12_STUDENT_ID: "student-1" }] }
      : { item: { id: 51 } };
  };
  await flushOutbox(db, mappings, call);
  await flushOutbox(db, mappings, call);
  assert.equal(appAdds, 0);
  assert.equal(
    db
      .prepare(
        "SELECT status FROM outbox WHERE type='application' AND id<>'new'",
      )
      .get().status,
    "UNCERTAIN",
  );
  assert.equal(
    db.prepare("SELECT status FROM outbox WHERE id='new'").get().status,
    "PENDING",
  );
});

test("схема участников читается отдельно от ЕУЗ, списка студентов и двух будущих процессов", async () => {
  const calls = [];
  const result = await inspectMemberSchema(async (m, p) => {
    calls.push(m);
    if (m === "crm.type.list")
      return {
        types: [{ title: "Участники клуба", id: 12, entityTypeId: 101 }],
      };
    assert.equal(p.entityTypeId, 101);
    if (m === "crm.category.list")
      return { categories: [{ id: 7, name: "Проверка", isDefault: "Y" }] };
    return {
      fields: {
        UF_CRM_12_STUDENT_ID: { type: "string" },
        title: { type: "string" },
      },
    };
  });
  assert.equal(result.entityTypeId, 101);
  assert.equal(result.mutations, 0);
  assert.deepEqual(calls, [
    "crm.type.list",
    "crm.item.fields",
    "crm.category.list",
  ]);
  assert.equal(result.keyReady, true);
  assert.equal(result.expectedFields.length, 24);
  assert.deepEqual(result.foundFields, ["UF_CRM_12_STUDENT_ID"]);
  assert.equal(result.missingFields.length, 23);
  assert.ok(result.missingFields.includes("UF_CRM_12_STUDY_GROUP"));
  assert.deepEqual(result.categories, [
    { id: 7, name: "Проверка", isDefault: true },
  ]);
  const fields = {
    title: {},
    UF_CRM_12_STUDENT_ID: { type: "string" },
    UF_CRM_12_FACULTY: { type: "enumeration", items: [{ ID: 99 }] },
  };
  await assert.rejects(
    inspectBitrixFields(mappings, async () => ({ fields })),
    /enumeration/,
  );
  assert.throws(
    () => validateMapping({ ...mappings, application: simple(101) }),
    /distinct/,
  );
  await assert.rejects(
    inspectInboxFields(inbox, async () => ({ fields: {} })),
    /Invalid inbox field/,
  );
});
