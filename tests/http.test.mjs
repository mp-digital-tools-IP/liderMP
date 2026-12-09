import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server/index.mjs";
import { openStore } from "../server/store.mjs";
async function setup() {
  const db = openStore();
  const { server } = createApp({ db });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    db,
    server,
    base,
    close: async () => {
      await new Promise((r) => server.close(r));
      db.close();
    },
  };
}
async function login(f, role) {
  const r = await fetch(f.base + "/api/demo/login", {
    method: "POST",
    headers: {
      origin: "http://127.0.0.1:4173",
      "content-type": "application/json",
    },
    body: JSON.stringify({ role }),
  });
  return {
    cookie: r.headers.get("set-cookie").split(";")[0],
    csrf: (await r.json()).csrf,
  };
}
const headers = (s) => ({
  cookie: s.cookie,
  "x-csrf-token": s.csrf,
  origin: "http://127.0.0.1:4173",
  "content-type": "application/json",
  "idempotency-key": crypto.randomUUID(),
});
test("unauthenticated requests are denied; CSRF and role checked on server", async () => {
  const f = await setup();
  try {
    assert.equal((await fetch(f.base + "/api/snapshot")).status, 401);
    const s = await login(f, "student");
    assert.equal(
      (
        await fetch(f.base + "/api/admin/operations", {
          headers: { cookie: s.cookie },
        })
      ).status,
      403,
    );
    const h = headers(s);
    delete h["x-csrf-token"];
    assert.equal(
      (
        await fetch(f.base + "/api/commands/accept", {
          method: "POST",
          headers: h,
          body: "{}",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(f.base + "/api/commands/accept", {
          method: "POST",
          headers: headers(s),
          body: "{}",
        })
      ).status,
      200,
    );
  } finally {
    await f.close();
  }
});
test("cross origin login denied", async () => {
  const f = await setup();
  try {
    assert.equal(
      (
        await fetch(f.base + "/api/demo/login", {
          method: "POST",
          headers: {
            origin: "https://evil.example",
            "content-type": "application/json",
          },
          body: '{"role":"admin"}',
        })
      ).status,
      403,
    );
  } finally {
    await f.close();
  }
});
test("report exports are real CSV and XLSX, student cannot export", async () => {
  const f = await setup();
  try {
    const a = await login(f, "admin");
    const csv = await fetch(f.base + "/api/admin/report?format=csv", {
      headers: { cookie: a.cookie },
    });
    assert.equal(csv.status, 200);
    assert.match(await csv.text(), /Направление/);
    const xlsx = await fetch(f.base + "/api/admin/report?format=xlsx", {
      headers: { cookie: a.cookie },
    });
    assert.equal(xlsx.status, 200);
    assert.equal(
      Buffer.from(await xlsx.arrayBuffer())
        .subarray(0, 2)
        .toString(),
      "PK",
    );
    const s = await login(f, "student");
    assert.equal(
      (
        await fetch(f.base + "/api/admin/report?format=xlsx", {
          headers: { cookie: s.cookie },
        })
      ).status,
      403,
    );
  } finally {
    await f.close();
  }
});
test("production fails closed without identity configuration; demo cannot bind publicly", () => {
  assert.throws(() => createApp({ mode: "production" }), /Production requires/);
  assert.throws(() => createApp({ host: "0.0.0.0" }), /loopback/);
});

test("demo login rejects inherited names and malformed role values", async () => {
  const f = await setup();
  try {
    for (const body of [
      null,
      { role: "toString" },
      { role: "__proto__" },
      { role: [] },
    ]) {
      const response = await fetch(f.base + "/api/demo/login", {
        method: "POST",
        headers: {
          origin: "http://127.0.0.1:4173",
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 400);
    }
  } finally {
    await f.close();
  }
});
