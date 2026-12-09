import { test } from "node:test";
import assert from "node:assert/strict";
import { readSheet } from "read-excel-file/node";
import { createApp } from "../server/index.mjs";
import { openStore, mutate, command } from "../server/store.mjs";
test("export preserves numeric debits, running balances and neutralizes formula strings", async () => {
  const db = openStore();
  const { server } = createApp({ db });
  const student = { id: "student-1", role: "student", scope: [] };
  command(db, student, "export-accept", {}, () =>
    mutate(db, student, "accept", {}),
  );
  command(db, student, "export-apply", {}, () =>
    mutate(db, student, "apply", { opportunity: "career", version: 1 }),
  );
  db.prepare("UPDATE people SET name='=1+1' WHERE id='student-1'").run();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const login = await fetch(base + "/api/demo/login", {
      method: "POST",
      headers: {
        origin: "http://127.0.0.1:4173",
        "content-type": "application/json",
      },
      body: '{"role":"admin"}',
    });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const csv = await (
      await fetch(base + "/api/admin/report?format=csv", {
        headers: { cookie },
      })
    ).text();
    assert.ok(csv.includes('"-5000"'));
    assert.ok(csv.includes('"\'=1+1"'));
    db.prepare("UPDATE people SET name=? WHERE id='student-1'").run("  =1+1");
    const spaced = await (
      await fetch(base + "/api/admin/report?format=csv", {
        headers: { cookie },
      })
    ).text();
    assert.ok(spaced.includes('"\'  =1+1"'));

    const buf = await (
      await fetch(base + "/api/admin/report?format=xlsx", {
        headers: { cookie },
      })
    ).arrayBuffer();
    const [headers, ...rows] = await readSheet(Buffer.from(buf), "Операции");
    const index = headers.indexOf("Доступно после");
    assert.ok(index > 0);
    const debitIndex = headers.indexOf("Доступно (изменение)");
    const reserved = rows.find((row) => row[debitIndex] === -5000);
    assert.ok(reserved);
    assert.equal(reserved[index], 5000);
    assert.equal(reserved[headers.indexOf("ФИО")], "'  =1+1");
  } finally {
    await new Promise((r) => server.close(r));
    db.close();
  }
});
